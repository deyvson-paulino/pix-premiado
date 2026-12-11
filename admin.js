
"use strict";

/* ============================================================
   PIX PLATAFORMA — PAINEL ADMINISTRATIVO
   API: /api/admin
   ============================================================ */

   const API = "https://choice-originally-finding-horizontal.trycloudflare.com/api/admin";
   
   /*const API = "/api/admin";*/
const TOKEN_KEY = "pix_admin_token";
const $ = id => document.getElementById(id);

let adminToken = sessionStorage.getItem(TOKEN_KEY) || "";
let sellersCache = [];
let currentProduct = null;
let currentCycle = null;
let currentAdminRole = "";
let adminsCache = [];

function isSuperadmin() {
    return currentAdminRole === "superadmin";
}

function money(cents) {
    return (Number(cents || 0) / 100).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL"
    });
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function dateText(value) {
    if (!value) return "—";

    const date = new Date(String(value).replace(" ", "T"));

    if (Number.isNaN(date.getTime())) {
        return escapeHTML(value);
    }

    return date.toLocaleString("pt-BR");
}

function statusText(status) {
    const labels = {
        paid: "Pago",
        pending: "Pendente",
        cancelled: "Cancelado",
        active: "Ativo",
        closed: "Encerrado",
        available: "Disponível",
        reserved: "Reservado",
        sold: "Vendido",
        blocked: "Bloqueado",
        deleted: "Excluído"
    };

    return labels[status] || status || "—";
}

function statusHTML(status) {
    const safe = escapeHTML(status || "");
    return `<span class="status ${safe}">${escapeHTML(statusText(status))}</span>`;
}

function showMessage(message, type = "success") {
    const element = $("global-message");

    element.textContent = message;
    element.className = `global-message show ${type}`;

    window.clearTimeout(showMessage.timer);

    showMessage.timer = window.setTimeout(() => {
        element.className = "global-message";
    }, 5000);
}

function setLoginMessage(message) {
    $("login-message").textContent = message || "";
}

function setAuthenticated(value) {
    $("login-screen").classList.toggle("hidden", value);
    $("admin-app").classList.toggle("hidden", !value);
}

async function apiRequest(path, options = {}) {
    const headers = {
        ...(options.headers || {})
    };

    if (adminToken) {
        headers.Authorization = `Bearer ${adminToken}`;
    }

    if (options.body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    const response = await fetch(`${API}${path}`, {
        ...options,
        headers
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401 || response.status === 403) {
        if (adminToken) {
            logout(false);
            setLoginMessage("Sua sessão expirou. Entre novamente.");
        }
        throw new Error(data.error || "Acesso não autorizado.");
    }

    if (!response.ok) {
        throw new Error(data.error || "Não foi possível concluir a solicitação.");
    }

    return data;
}

function showSection(section) {
    const restrictedSections = [
        "admins",
        "cycles",
        "commission",
        "audit",
        "promotions"
    ];

    if (
        restrictedSections.includes(section) &&
        !isSuperadmin()
    ) {
        showMessage("Você não tem permissão para acessar esta seção.", "error");
        return;
    }

    document.querySelectorAll(".page-section").forEach(element => {
        element.classList.add("hidden");
    });

    const target = $(`section-${section}`);

    if (target) {
        target.classList.remove("hidden");
    }

    document.querySelectorAll(".nav-link").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.section === section
        );
    });

    const titles = {
        dashboard: "Visão geral",
        sellers: "Vendedores",
        products: "Produtos",
        orders: "Pedidos",
        cycles: "Ciclos e relatórios",
        commission: "Comissões",
        audit: "Auditoria",
        admins: "Administradores",
        promotions: "Promoções"
    };

    $("page-title").textContent = titles[section] || "Administração";

    if (section === "dashboard") loadDashboard();
    if (section === "sellers") loadSellers();
    if (section === "orders") loadOrders();
    if (section === "cycles") loadCycles();
    if (section === "commission") loadCommission();
    if (section === "admins") loadAdmins();
    if (section === "audit") loadAudit();
    if (section === "promotions") loadPromotions();

    if (section === "products") {
        loadSellers().then(fillSellerSelects);
    }
}

async function login(email, password) {
    const data = await apiRequest("/login", {
        method: "POST",
        body: JSON.stringify({ email, password })
    });

    adminToken = data.token;
    sessionStorage.setItem(TOKEN_KEY, adminToken);

    $("admin-name").textContent = data.admin.name || "Administrador";

    setAuthenticated(true);
    setLoginMessage("");

    await loadMe();
    await loadDashboard();

    showMessage("Login realizado com sucesso.");
}

async function loadMe() {
    const data = await apiRequest("/me");

    $("admin-name").textContent =
        data.admin?.name || "Administrador";

    currentAdminRole = data.admin?.role || "admin";

    // Gerenciamento de administradores
    $("nav-admins")?.classList.toggle(
        "hidden",
        !isSuperadmin()
    );

    // Funções exclusivas do superadministrador
    ["cycles", "commission", "audit", "promotions"].forEach(section => {
        const button = document.querySelector(
            `.nav-link[data-section="${section}"]`
        );

        button?.classList.toggle("hidden", !isSuperadmin());
    });
}

function logout(showNotice = true) {
    adminToken = "";
    currentAdminRole = "";
    sessionStorage.removeItem(TOKEN_KEY);

    setAuthenticated(false);

    if (showNotice) {
        setLoginMessage("Você saiu do painel administrativo.");
    }
}

/* ============================================================
   DASHBOARD
   ============================================================ */

async function loadDashboard() {
    try {
        const data = await apiRequest("/dashboard");

        $("stat-sellers").textContent = data.sellers ?? 0;
        $("stat-products").textContent = data.products ?? 0;
        $("stat-orders").textContent = data.orders?.total ?? 0;
        $("stat-paid").textContent = data.orders?.paid ?? 0;

        $("stat-gross").textContent =
            money(data.financial?.grossCents);

        $("stat-pending").textContent =
            money(data.financial?.pendingCents);

        $("stat-commission").textContent =
            money(data.financial?.commissionCents);

        $("stat-net").textContent =
            money(data.financial?.netCents);

        $("dash-paid").textContent = data.orders?.paid ?? 0;
        $("dash-pending").textContent = data.orders?.pending ?? 0;
        $("dash-cancelled").textContent = data.orders?.cancelled ?? 0;

        $("dash-active-cycles").textContent =
            data.cycles?.active ?? 0;

        $("dash-closed-cycles").textContent =
            data.cycles?.closed ?? 0;

    } catch (error) {
        showMessage(error.message, "error");
    }
}

/* ============================================================
   VENDEDORES
   ============================================================ */


   async function loadSellers() {
    try {
        const data = await apiRequest("/sellers");

        // Guardar vendedores recebidos da API
        sellersCache = Array.isArray(data.sellers)
            ? data.sellers
            : [];

        // Localizar tabela
        const tbody = document.getElementById("sellers-table");

        if (!tbody) {
            throw new Error("Tabela de vendedores não encontrada no HTML.");
        }

        // Exibir mensagem quando não houver vendedores
        if (sellersCache.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="8" class="empty">
                        Nenhum vendedor encontrado.
                    </td>
                </tr>
            `;

            fillSellerSelects();
            return sellersCache;
        }

        // Construir e inserir linhas
        tbody.innerHTML = sellersCache.map(seller => {

            const deleted = Boolean(seller.deleted_at);
            const active = Number(seller.active) === 1;

            const sellerStatus = deleted
                ? "deleted"
                : active
                    ? "active"
                    : "blocked";

            return `
                <tr>
                    <td>${seller.id}</td>
                    <td>${escapeHTML(seller.name)}</td>
                    <td>${escapeHTML(seller.email)}</td>
                    <td>${escapeHTML(seller.slug)}</td>
                    <td>${seller.total_products ?? 0}</td>
                    <td>${seller.total_orders ?? 0}</td>
                    <td>${statusHTML(sellerStatus)}</td>
                    <td>
                        <div class="table-actions">
                        <button
                        class="btn secondary"
                        data-action="seller-products"
                        data-id="${seller.id}">
                        Catálogo
                    </button>
                    
                    ${!deleted ? `
                        <button
                            class="btn secondary"
                            data-action="seller-block"
                            data-id="${seller.id}">
                            ${active ? "Bloquear" : "Desbloquear"}
                        </button>
                    
                        <button
                            class="btn danger"
                            data-action="seller-delete"
                            data-id="${seller.id}">
                            Excluir
                        </button>
                    ` : ""}
                        </div>
                    </td>
                </tr>
            `;
        }).join("");

        fillSellerSelects();

        return sellersCache;

    } catch (error) {
        showMessage(error.message, "error");
        return [];
    }
}


// ============================================================
// BLOQUEAR E DESBLOQUEAR VENDEDOR
// ============================================================

async function toggleSellerBlock(id) {

    const seller = sellersCache.find(
        item => Number(item.id) === Number(id)
    );

    if (!seller) {
        showMessage("Vendedor não encontrado.", "error");
        return;
    }

    if (seller.deleted_at) {
        showMessage("Este vendedor já foi excluído.", "error");
        return;
    }

    const blocked = Number(seller.active) === 1;

    const action = blocked ? "bloquear" : "desbloquear";

    if (!confirm(`Deseja realmente ${action} este vendedor?`)) {
        return;
    }

    try {

        await apiRequest(`/sellers/${id}/block`, {
            method: "PATCH",
            body: JSON.stringify({
                blocked
            })
        });

        showMessage(
            blocked
                ? "Vendedor bloqueado com sucesso."
                : "Vendedor desbloqueado com sucesso.",
            "success"
        );

        await loadSellers();

    } catch (error) {
        showMessage(error.message, "error");
    }
}


// ============================================================
// EXCLUSÃO LÓGICA DE VENDEDOR
// ============================================================

async function deleteSeller(id) {

    const seller = sellersCache.find(
        item => Number(item.id) === Number(id)
    );

    if (!seller) {
        showMessage("Vendedor não encontrado.", "error");
        return;
    }

    if (seller.deleted_at) {
        showMessage("Este vendedor já foi excluído.", "error");
        return;
    }

    const confirmed = confirm(
        `ATENÇÃO!\n\nDeseja realmente excluir o vendedor "${seller.name}"?\n\nOs produtos, pedidos e histórico financeiro serão preservados.`
    );

    if (!confirmed) {
        return;
    }

    try {

        await apiRequest(`/sellers/${id}`, {
            method: "DELETE"
        });

        showMessage(
            "Vendedor excluído com sucesso.",
            "success"
        );

        await loadSellers();

    } catch (error) {
        showMessage(error.message, "error");
    }
}


function fillSellerSelects() {
    const options = sellersCache.map(seller => `
        <option value="${seller.id}">
            ${escapeHTML(seller.name)} — #${seller.id}
        </option>
    `).join("");

    const productsSelect = $("products-seller");
    const ordersSelect = $("orders-seller");

    const previousProduct = productsSelect.value;
    const previousOrder = ordersSelect.value;

    productsSelect.innerHTML =
        `<option value="">Selecione um vendedor</option>${options}`;

    ordersSelect.innerHTML =
        `<option value="">Todos os vendedores</option>${options}`;

    productsSelect.value = previousProduct;
    ordersSelect.value = previousOrder;
}

/* ============================================================
   PRODUTOS
   ============================================================ */

async function loadProducts() {
    const sellerId = $("products-seller").value;

    if (!sellerId) {
        showMessage("Selecione um vendedor.", "error");
        return;
    }

    try {
        const data = await apiRequest(
            `/sellers/${encodeURIComponent(sellerId)}/products`
        );

        $("products-seller-info").textContent =
            `${data.seller.name} — ${data.seller.email}`;

        const products = data.products || [];

        $("products-table").innerHTML = products.length
            ? products.map(product => `
                <tr>
                    <td>${escapeHTML(product.product_number)}</td>
                    <td>${escapeHTML(product.name)}</td>
                    <td>${money(product.price_cents)}</td>
                    <td>${statusHTML(product.status)}</td>
                    <td>${Number(product.active) === 1 ? "Sim" : "Não"}</td>
                    <td>
                        <button class="btn secondary"
                            data-action="edit-product"
                            data-id="${product.id}">
                            Editar
                        </button>
                    </td>
                </tr>
            `).join("")
            : `<tr><td colspan="6" class="empty">Nenhum produto encontrado.</td></tr>`;

        window.currentProducts = products;

    } catch (error) {
        showMessage(error.message, "error");
    }
}

function openProductEditor(productId) {
    const products = window.currentProducts || [];

    const product = products.find(
        item => Number(item.id) === Number(productId)
    );

    if (!product) {
        showMessage("Produto não encontrado na lista atual.", "error");
        return;
    }

    currentProduct = product;

    $("edit-product-id").value = product.id;
    $("edit-product-name").value = product.name || "";
    $("edit-product-description").value = product.description || "";
    $("edit-product-image").value = product.image_url || "";
    $("edit-product-price").value =
        (Number(product.price_cents || 0) / 100).toFixed(2);

    $("edit-product-active").checked =
        Number(product.active) === 1;

    $("product-form-message").textContent = "";

    $("product-dialog").showModal();
}

async function saveProduct(event) {
    event.preventDefault();

    if (!currentProduct) return;

    const price = Number($("edit-product-price").value);

    if (!Number.isFinite(price) || price < 0) {
        $("product-form-message").textContent = "Informe um preço válido.";
        return;
    }

    const payload = {
        name: $("edit-product-name").value.trim(),
        description: $("edit-product-description").value,
        imageUrl: $("edit-product-image").value.trim(),
        priceCents: Math.round(price * 100),
        active: $("edit-product-active").checked ? 1 : 0
    };

    try {
        await apiRequest(`/products/${currentProduct.id}`, {
            method: "PATCH",
            body: JSON.stringify(payload)
        });

        $("product-dialog").close();
        currentProduct = null;

        showMessage("Produto atualizado com sucesso.");
        await loadProducts();

    } catch (error) {
        $("product-form-message").textContent = error.message;
    }
}

/* ============================================================
   PEDIDOS
   ============================================================ */

async function loadOrders() {
    try {
        const params = new URLSearchParams();

        const status = $("orders-status").value;
        const sellerId = $("orders-seller").value;

        if (status) params.set("status", status);
        if (sellerId) params.set("sellerId", sellerId);

        const query = params.toString();
        const data = await apiRequest(`/orders${query ? `?${query}` : ""}`);

        const orders = data.orders || [];

        $("orders-table").innerHTML = orders.length
            ? orders.map(order => `
                <tr>
                    <td>#${order.id}</td>
                    <td>${escapeHTML(order.seller_name)}</td>
                    <td>${escapeHTML(order.customer_name)}</td>
                    <td>${dateText(order.created_at)}</td>
                    <td>${money(order.total_cents)}</td>
                    <td>${statusHTML(order.payment_status)}</td>
                    <td>
                        <div class="table-actions">
                            <button class="btn secondary"
                                data-action="order-details"
                                data-id="${order.id}">
                                Detalhes
                            </button>
                            ${order.payment_status === "pending" ? `
                                <button class="btn danger"
                                    data-action="cancel-order"
                                    data-id="${order.id}">
                                    Cancelar
                                </button>
                            ` : ""}
                            ${order.payment_status === "paid" &&
Number(order.admin_hidden) !== 1 ? `
    <button class="btn warning"
        data-action="hide-order"
        data-id="${order.id}">
        Cancelar e reembolsar
    </button>
` : ""}
                        </div>
                    </td>
                </tr>
            `).join("")
            : `<tr><td colspan="7" class="empty">Nenhum pedido encontrado.</td></tr>`;

        window.currentOrders = orders;

    } catch (error) {
        showMessage(error.message, "error");
    }
}

function showOrderDetails(orderId) {
    const order = (window.currentOrders || []).find(
        item => Number(item.id) === Number(orderId)
    );

    if (!order) return;

    const items = (order.items || []).map(item => `
        • ${escapeHTML(item.product_name || "Produto")}
        — ${money(item.unit_price_cents)}
        × ${item.quantity}
    `).join("\n");

    alert(
        `PEDIDO #${order.id}\n\n` +
        `Cliente: ${order.customer_name}\n` +
        `Telefone: ${order.customer_phone || "—"}\n` +
        `Vendedor: ${order.seller_name}\n` +
        `Pagamento: ${statusText(order.payment_status)}\n` +
        `Método: ${order.payment_method || "—"}\n` +
        `Total: ${money(order.total_cents)}\n\n` +
        `PRODUTOS:\n${items || "Sem itens listados."}`
    );
}

async function cancelOrder(orderId) {
    if (!confirm(`Deseja cancelar o pedido #${orderId}?`)) return;

    try {
        const result = await apiRequest(`/orders/${orderId}/cancel`, {
            method: "PATCH",
            body: JSON.stringify({})
        });

        showMessage(result.message || "Pedido cancelado.");
        await loadOrders();
        await loadDashboard();

    } catch (error) {
        showMessage(error.message, "error");
    }
}
/*
async function hideOrder(orderId) {
    if (!confirm(
        `Deseja ocultar o pedido #${orderId} da área do vendedor?`
    )) return;

    try {
        const result = await apiRequest(`/orders/${orderId}/hide`, {
            method: "PATCH",
            body: JSON.stringify({})
        });

        showMessage(result.message || "Pedido ocultado.");
        await loadOrders();

    } catch (error) {
        showMessage(error.message, "error");
    }
}
*/



function askOrderReason(orderId, isPaid) {
    return new Promise(resolve => {
        const overlay = document.createElement("div");

        overlay.style.cssText = `
            position: fixed;
            inset: 0;
            background: rgba(0,0,0,.75);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 999999;
            padding: 20px;
        `;

        const modal = document.createElement("div");

        modal.style.cssText = `
            background: white;
            color: #222;
            width: 100%;
            max-width: 450px;
            padding: 24px;
            border-radius: 12px;
            box-sizing: border-box;
        `;

        modal.innerHTML = `
            <h3>Pedido #${orderId}</h3>
            <p>${isPaid
                ? "Informe o motivo do cancelamento e reembolso:"
                : "Informe o motivo do cancelamento:"
            }</p>

            <textarea
                id="order-reason-input"
                placeholder="Digite o motivo aqui..."
                rows="5"
                style="
                    width:100%;
                    padding:12px;
                    box-sizing:border-box;
                    border:1px solid #ccc;
                    border-radius:8px;
                    font:inherit;
                "
            ></textarea>

            <div style="
                display:flex;
                justify-content:flex-end;
                gap:10px;
                margin-top:15px;
            ">
                <button type="button" id="reason-cancel"
                    class="btn secondary">Voltar</button>

                <button type="button" id="reason-confirm"
                    class="btn warning">Continuar</button>
            </div>
        `;

        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        const textarea = modal.querySelector("#order-reason-input");

        textarea.focus();

        modal.querySelector("#reason-cancel").onclick = () => {
            overlay.remove();
            resolve(null);
        };

        modal.querySelector("#reason-confirm").onclick = () => {
            const reason = textarea.value.trim();

            if (reason.length < 3) {
                alert("Digite pelo menos 3 caracteres.");
                textarea.focus();
                return;
            }

            if (reason.length > 1000) {
                alert("O motivo pode ter no máximo 1000 caracteres.");
                textarea.focus();
                return;
            }

            overlay.remove();
            resolve(reason);
        };
    });
}



async function hideOrder(orderId) {
    const order = (window.currentOrders || []).find(
        item => Number(item.id) === Number(orderId)
    );

    if (!order) {
        showMessage("Pedido não encontrado na lista.", "error");
        return;
    }

    const isPaid = order.payment_status === "paid";

    const reason = await askOrderReason(orderId, isPaid);

    if (reason === null) return;

    let refundConfirmed = false;

    if (isPaid) {
        refundConfirmed = confirm(
            `REEMBOLSO DO PEDIDO #${orderId}\n\n` +
            `Valor: ${money(order.total_cents)}\n\n` +
            `O valor já foi devolvido ao cliente?\n\n` +
            `Esta ação não realiza a transferência Pix.`
        );

        if (!refundConfirmed) return;

    } else {
        if (!confirm(
            `Confirma cancelar o pedido #${orderId}?\n\n` +
            `Os produtos voltarão ao estoque.`
        )) return;
    }

    try {
        const result = await apiRequest(`/orders/${orderId}/hide`, {
            method: "PATCH",
            body: JSON.stringify({
                reason,
                refundConfirmed
            })
        });

        showMessage(result.message || "Operação concluída.");

        await loadOrders();
        await loadDashboard();
        await loadCycles();

    } catch (error) {
        console.error("Erro ao processar pedido:", error);
        showMessage(error.message, "error");
    }
}


/* ============================================================
   CICLOS E RELATÓRIOS
   ============================================================ */

async function loadCycles() {
    try {
        const data = await apiRequest("/cycles");
        const cycles = data.cycles || [];

        $("cycles-table").innerHTML = cycles.length
            ? cycles.map(cycle => `
                <tr>
                    <td>#${cycle.id}</td>
                    <td>${escapeHTML(cycle.seller_name)}</td>
                    <td>${statusHTML(cycle.status)}</td>
                    <td>${cycle.summary?.soldProducts ?? 0}/${cycle.summary?.totalProducts ?? 100}</td>
                    <td>${money(cycle.summary?.grossCents)}</td>
                    <td>${money(cycle.summary?.commissionCents)}</td>
                    <td>
                        <div class="table-actions">
                            <button class="btn secondary"
                                data-action="cycle-details"
                                data-id="${cycle.id}">
                                Relatório
                            </button>
                            ${cycle.status === "active" ? `
                                <button class="btn warning"
                                    data-action="close-cycle"
                                    data-id="${cycle.id}">
                                    Encerrar
                                </button>
                            ` : ""}
                        </div>
                    </td>
                </tr>
            `).join("")
            : `<tr><td colspan="7" class="empty">Nenhum ciclo encontrado.</td></tr>`;

    } catch (error) {
        showMessage(error.message, "error");
    }
}

async function loadCycleDetails(cycleId) {
    try {
        const data = await apiRequest(`/cycles/${cycleId}`);

        currentCycle = data;

        const cycle = data.cycle || {};
        const totals = data.totals || {};
        const orders = data.orders || [];

        $("cycle-details").classList.remove("hidden");

        $("cycle-details").innerHTML = `
            <h3>Relatório do ciclo #${cycle.id}</h3>
            <p class="muted">
                Vendedor: ${escapeHTML(cycle.seller_name || "—")}
                · Status: ${escapeHTML(statusText(cycle.status))}
            </p>

            <div class="two-column">
                <div>
                    <div class="info-row"><span>Pedidos</span><strong>${totals.totalOrders ?? 0}</strong></div>
                    <div class="info-row"><span>Pedidos pagos</span><strong>${totals.paidOrders ?? 0}</strong></div>
                    <div class="info-row"><span>Pendentes</span><strong>${totals.pendingOrders ?? 0}</strong></div>
                    <div class="info-row"><span>Cancelados</span><strong>${totals.cancelledOrders ?? 0}</strong></div>
                    <div class="info-row"><span>Produtos vendidos</span><strong>${totals.soldProducts ?? 0}/${totals.totalProducts ?? 100}</strong></div>
                </div>
                <div>
                    <div class="info-row"><span>Faturamento bruto</span><strong>${money(totals.grossCents)}</strong></div>
                    <div class="info-row"><span>Valores pendentes</span><strong>${money(totals.pendingCents)}</strong></div>
                    <div class="info-row"><span>Comissão</span><strong>${money(totals.commissionCents)}</strong></div>
                    <div class="info-row"><span>Líquido</span><strong>${money(totals.netCents)}</strong></div>
                    <div class="info-row"><span>Relatório registrado</span><strong>${cycle.report_printed_at ? "Sim" : "Não"}</strong></div>
                </div>
            </div>

            <h3>Pedidos do ciclo</h3>
            <div class="table-wrap">
                <table>
                    <thead>
                        <tr><th>Pedido</th><th>Cliente</th><th>Data</th><th>Valor</th><th>Status</th></tr>
                    </thead>
                    <tbody>
                        ${orders.length ? orders.map(order => `
                            <tr>
                                <td>#${order.id}</td>
                                <td>${escapeHTML(order.customer_name)}</td>
                                <td>${dateText(order.created_at)}</td>
                                <td>${money(order.total_cents)}</td>
                                <td>${statusHTML(order.payment_status)}</td>
                            </tr>
                        `).join("") : `
                            <tr><td colspan="5" class="empty">Nenhum pedido.</td></tr>
                        `}
                    </tbody>
                </table>
            </div>

            <div class="toolbar" style="margin-top:16px">
                <button class="btn secondary" data-action="print-cycle" data-id="${cycle.id}">
                    Imprimir relatório
                </button>
                ${cycle.status === "closed" && !cycle.report_printed_at ? `
                    <button class="btn warning" data-action="mark-printed" data-id="${cycle.id}">
                        Registrar impressão realizada
                    </button>
                ` : ""}
                ${cycle.status === "closed" && cycle.report_printed_at ? `
    <button class="btn primary" data-action="start-next-cycle" data-id="${cycle.id}">
        Iniciar próximo ciclo
    </button>
` : ""}
            </div>

            <p class="muted">
    Após encerrar o ciclo e registrar a impressão do relatório,
    o superadministrador poderá iniciar um novo ciclo.
    O histórico financeiro anterior será preservado.
</p>
        `;

        $("cycle-details").scrollIntoView({
            behavior: "smooth",
            block: "start"
        });

    } catch (error) {
        showMessage(error.message, "error");
    }
}

function printCycleReport() {
    if (!currentCycle) return;

    const cycle = currentCycle.cycle || {};
    const totals = currentCycle.totals || {};
    const orders = currentCycle.orders || [];

    const rows = orders.map(order => `
        <tr>
            <td>#${escapeHTML(order.id)}</td>
            <td>${escapeHTML(order.customer_name)}</td>
            <td>${escapeHTML(order.created_at)}</td>
            <td>${money(order.total_cents)}</td>
            <td>${escapeHTML(statusText(order.payment_status))}</td>
        </tr>
    `).join("");

    const report = `
        <!doctype html>
        <html lang="pt-BR">
        <head>
            <meta charset="utf-8">
            <title>Relatório do ciclo ${cycle.id}</title>
            <style>
                body{font:14px Arial,sans-serif;color:#111;margin:30px}
                h1,h2{margin-bottom:8px}
                .meta{color:#555;margin-bottom:25px}
                .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
                .item{padding:10px;border:1px solid #ddd}
                table{width:100%;border-collapse:collapse;margin-top:20px}
                th,td{padding:9px;border:1px solid #ddd;text-align:left}
                th{background:#eee}
                @media print{body{margin:12mm}}
            </style>
        </head>
        <body>
            <h1>PIX PLATAFORMA</h1>
            <h2>Relatório financeiro — Ciclo #${escapeHTML(cycle.id)}</h2>
            <div class="meta">
                Vendedor: ${escapeHTML(cycle.seller_name)}<br>
                E-mail: ${escapeHTML(cycle.seller_email)}<br>
                Loja: ${escapeHTML(cycle.seller_slug)}<br>
                Início: ${escapeHTML(cycle.started_at)}<br>
                Encerramento: ${escapeHTML(cycle.closed_at || "Não encerrado")}<br>
                Gerado em: ${new Date().toLocaleString("pt-BR")}
            </div>

            <h2>Resumo financeiro</h2>
            <div class="grid">
                <div class="item">Pedidos: <strong>${totals.totalOrders ?? 0}</strong></div>
                <div class="item">Pedidos pagos: <strong>${totals.paidOrders ?? 0}</strong></div>
                <div class="item">Pedidos pendentes: <strong>${totals.pendingOrders ?? 0}</strong></div>
                <div class="item">Pedidos cancelados: <strong>${totals.cancelledOrders ?? 0}</strong></div>
                <div class="item">Produtos vendidos: <strong>${totals.soldProducts ?? 0}/${totals.totalProducts ?? 100}</strong></div>
                <div class="item">Faturamento bruto: <strong>${money(totals.grossCents)}</strong></div>
                <div class="item">Valores pendentes: <strong>${money(totals.pendingCents)}</strong></div>
                <div class="item">Comissão: <strong>${money(totals.commissionCents)}</strong></div>
                <div class="item">Líquido: <strong>${money(totals.netCents)}</strong></div>
            </div>

            <h2>Pedidos</h2>
            <table>
                <thead>
                    <tr><th>Pedido</th><th>Cliente</th><th>Data</th><th>Valor</th><th>Status</th></tr>
                </thead>
                <tbody>${rows || "<tr><td colspan='5'>Nenhum pedido registrado.</td></tr>"}</tbody>
            </table>
            <p>Documento gerado pelo painel administrativo da PIX Plataforma.</p>
            <script>window.onload = () => window.print();<\/script>
        </body>
        </html>
    `;

    const printWindow = window.open("", "_blank");

    if (!printWindow) {
        showMessage("O navegador bloqueou a janela de impressão. Permita pop-ups para este endereço.", "error");
        return;
    }

    printWindow.document.open();
    printWindow.document.write(report);
    printWindow.document.close();
}

async function closeCycle(cycleId) {
    if (!confirm(
        `Deseja encerrar o ciclo #${cycleId}? Essa operação impede novas vendas nesse ciclo.`
    )) return;

    try {
        const result = await apiRequest(`/cycles/${cycleId}/close`, {
            method: "POST",
            body: JSON.stringify({})
        });

        showMessage(result.message || "Ciclo encerrado.");
        await loadCycles();
        await loadCycleDetails(cycleId);
        await loadDashboard();

    } catch (error) {
        showMessage(error.message, "error");
    }
}

async function markCyclePrinted(cycleId) {
    if (!confirm(
        "Confirma que o relatório deste ciclo foi efetivamente impresso ou salvo em PDF e conferido?"
    )) return;

    try {
        const result = await apiRequest(`/cycles/${cycleId}/printed`, {
            method: "POST",
            body: JSON.stringify({})
        });

        showMessage(result.message || "Impressão registrada.");
        await loadCycles();
        await loadCycleDetails(cycleId);

    } catch (error) {
        showMessage(error.message, "error");
    }
}

async function startNextCycle(cycleId) {
    const confirmation = confirm(
        `Iniciar um novo ciclo para este vendedor?\n\n` +
        `O histórico financeiro do ciclo #${cycleId} será preservado. ` +
        `Os 100 produtos serão liberados para um novo ciclo.`
    );

    if (!confirmation) return;

    try {
        const result = await apiRequest(
            `/cycles/${cycleId}/start-next`,
            {
                method: "POST",
                body: JSON.stringify({})
            }
        );

        $("cycle-details").classList.add("hidden");

        showMessage(
            result.message ||
            "Novo ciclo iniciado. O histórico anterior foi preservado."
        );

        await loadCycles();
        await loadDashboard();

        if (result.result?.newCycle?.id) {
            await loadCycleDetails(result.result.newCycle.id);
        }

    } catch (error) {
        showMessage(error.message, "error");
    }
}

/* ============================================================
   COMISSÃO
   ============================================================ */

async function loadCommission() {
    try {
        const data = await apiRequest("/commission");
        const commission = data.commission || {};

        $("commission-threshold").value =
            (Number(commission.commission_threshold_cents ?? commission.thresholdCents ?? 0) / 100).toFixed(2);

        $("commission-below").value =
            (Number(commission.commission_below_bps ?? commission.belowBps ?? 0) / 100).toFixed(2);

        $("commission-above").value =
            (Number(commission.commission_above_bps ?? commission.aboveBps ?? 0) / 100).toFixed(2);

    } catch (error) {
        showMessage(error.message, "error");
    }
}

async function saveCommission(event) {
    event.preventDefault();

    const threshold = Number($("commission-threshold").value);
    const below = Number($("commission-below").value);
    const above = Number($("commission-above").value);

    if (
        !Number.isFinite(threshold) ||
        !Number.isFinite(below) ||
        !Number.isFinite(above) ||
        threshold < 0 ||
        below < 0 || below > 100 ||
        above < 0 || above > 100
    ) {
        showMessage("Confira os valores de comissão.", "error");
        return;
    }

    if (!confirm(
        "Salvar as novas regras de comissão? Confirme que elas serão aplicadas conforme a regra de novos ciclos do sistema."
    )) return;

    try {
        const result = await apiRequest("/commission", {
            method: "PATCH",
            body: JSON.stringify({
                thresholdCents: Math.round(threshold * 100),
                belowBps: Math.round(below * 100),
                aboveBps: Math.round(above * 100)
            })
        });

        showMessage(result.message || "Comissão atualizada.");
        await loadCommission();

    } catch (error) {
        showMessage(error.message, "error");
    }
}

/* ============================================================
   PROMOÇÕES
   ============================================================ */

   async function loadPromotions() {
    try {
        const data = await apiRequest("/promotions");

        const promotion = data.promotion || data;

        const creditCents = Number(
            promotion.creditPerProductCents ??
            promotion.credit_per_product_cents ??
            promotion.promo_credit_per_product_cents ??
            5000
        );

        $("promo-credit-per-product").value =
            (creditCents / 100).toFixed(2);

        const message = $("promotion-form-message");

        if (message) {
            message.textContent = "";
            message.className = "message full-width";
        }

    } catch (error) {
        showMessage(error.message, "error");
    }
}

async function savePromotions(event) {
    event.preventDefault();

    const credit = Number(
        $("promo-credit-per-product").value
    );

    const message = $("promotion-form-message");

    if (
        !Number.isFinite(credit) ||
        credit <= 0 ||
        credit > 100000
    ) {
        if (message) {
            message.textContent = "Informe um valor promocional válido.";
            message.className = "message full-width error";
        }

        return;
    }

    const creditCents = Math.round(credit * 100);

    if (!confirm(
        "Deseja salvar o novo crédito promocional por produto?\n\n" +
        `Crédito: ${money(creditCents)}\n\n` +
        "A configuração será aplicada aos próximos ciclos, sem alterar ciclos já iniciados."
    )) {
        return;
    }

    try {
        const result = await apiRequest("/promotions", {
            method: "PATCH",
            body: JSON.stringify({
                creditPerProductCents: creditCents
            })
        });

        if (message) {
            message.textContent =
                result.message || "Configuração promocional salva com sucesso.";

            message.className = "message full-width success";
        }

        await loadPromotions();

        showMessage(
            result.message || "Configuração promocional atualizada."
        );

    } catch (error) {
        if (message) {
            message.textContent = error.message;
            message.className = "message full-width error";
        }

        showMessage(error.message, "error");
    }
}

/* ============================================================
   AUDITORIA
   ============================================================ */

async function loadAudit() {
    try {
        const data = await apiRequest("/audit?limit=200");
        const records = data.records || [];

        $("audit-table").innerHTML = records.length
            ? records.map(record => `
                <tr>
                    <td>${dateText(record.created_at)}</td>
                    <td>${escapeHTML(record.admin_name || "Administrador")}</td>
                    <td>${escapeHTML(record.action)}</td>
                    <td>${escapeHTML(record.entity_type)}</td>
                    <td>${escapeHTML(record.entity_id ?? "—")}</td>
                    <td>${escapeHTML(record.seller_name || "—")}</td>
                    <td>
                        <button class="btn secondary"
                            data-action="audit-details"
                            data-id="${record.id}">
                            Ver
                        </button>
                    </td>
                </tr>
            `).join("")
            : `<tr><td colspan="7" class="empty">Nenhum registro de auditoria.</td></tr>`;

        window.currentAudit = records;

    } catch (error) {
        showMessage(error.message, "error");
    }
}

function showAuditDetails(recordId) {
    const record = (window.currentAudit || []).find(
        item => Number(item.id) === Number(recordId)
    );

    if (!record) return;

    let details = record.details || {};

    try {
        if (typeof details === "string") {
            details = JSON.parse(details);
        }
    } catch {
        details = { texto: String(details) };
    }

    alert(
        `AUDITORIA #${record.id}\n\n` +
        `Ação: ${record.action}\n` +
        `Entidade: ${record.entity_type}\n` +
        `ID: ${record.entity_id ?? "—"}\n` +
        `Administrador: ${record.admin_name || "—"}\n\n` +
        JSON.stringify(details, null, 2)
    );
}


/* ============================================================
   GERENCIAMENTO DE ADMINISTRADORES
   ============================================================ */

   function adminIsActive(admin) {
    const value = admin.active ?? admin.is_active ?? admin.status;

    return (
        value === true ||
        value === 1 ||
        value === "1" ||
        value === "active" ||
        value === "ativo"
    );
}

async function loadAdmins() {
    const tbody = $("admins-table");

    if (!tbody) return;

    tbody.innerHTML = `
        <tr>
            <td colspan="7">Carregando administradores...</td>
        </tr>
    `;

    try {
        const data = await apiRequest("/admins");

        adminsCache = Array.isArray(data.admins)
            ? data.admins
            : [];

        if (!adminsCache.length) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="7" class="empty">
                        Nenhum administrador encontrado.
                    </td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = adminsCache.map(admin => {
            const active = adminIsActive(admin);
            const role = admin.role || "admin";

            return `
                <tr>
                    <td>${escapeHTML(admin.id)}</td>
                    <td>${escapeHTML(admin.name)}</td>
                    <td>${escapeHTML(admin.email)}</td>

                    <td>
                        ${role === "superadmin"
                            ? "Superadministrador"
                            : "Administrador"}
                    </td>

                    <td>${active ? "Ativo" : "Inativo"}</td>

                    <td>${dateText(admin.created_at)}</td>

                    <td>
                        <div class="table-actions">

                            <button
                                class="btn secondary"
                                data-action="admin-toggle-role"
                                data-id="${Number(admin.id)}">
                                ${role === "superadmin"
                                    ? "Tornar admin"
                                    : "Promover"}
                            </button>

                            <button
                            class="btn secondary"
                            data-action="admin-toggle-status"
                            data-id="${Number(admin.id)}">
                            ${active ? "Desativar" : "Ativar"}
                        </button>

                        ${role === "admin" ? `
                            <button
                                class="btn secondary"
                                data-action="admin-edit"
                                data-id="${Number(admin.id)}">
                                Editar
                            </button>

                            <button
                                class="btn danger"
                                data-action="admin-delete"
                                data-id="${Number(admin.id)}">
                                Excluir
                            </button>
                        ` : ""}

                        </div>
                    </td>
                </tr>
            `;
        }).join("");

    } catch (error) {
        showMessage(error.message, "error");
    }
}

async function createAdmin(event) {
    event.preventDefault();

    const name = $("new-admin-name").value.trim();
    const email = $("new-admin-email").value.trim();
    const password = $("new-admin-password").value;

    const message = $("admin-create-message");

    try {
        await apiRequest("/admins", {
            method: "POST",
            body: JSON.stringify({
                name,
                email,
                password
            })
        });

        $("admin-create-form").reset();

        message.textContent =
            "Administrador cadastrado com sucesso.";

        message.className = "message full-width success";

        await loadAdmins();

    } catch (error) {
        message.textContent = error.message;

        message.className = "message full-width error";
    }
}

async function toggleAdminStatus(id) {
    const admin = adminsCache.find(
        item => Number(item.id) === Number(id)
    );

    if (!admin) return;

    const newStatus = !adminIsActive(admin);

    const action = newStatus ? "ativar" : "desativar";

    if (!confirm(`Deseja realmente ${action} este administrador?`)) {
        return;
    }

    try {
        await apiRequest(`/admins/${id}/status`, {
            method: "PATCH",
            body: JSON.stringify({
                active: newStatus
            })
        });

        showMessage("Status atualizado com sucesso.");

        await loadAdmins();

    } catch (error) {
        showMessage(error.message, "error");
    }
}

async function toggleAdminRole(id) {
    const admin = adminsCache.find(
        item => Number(item.id) === Number(id)
    );

    if (!admin) return;

    const newRole = admin.role === "superadmin"
        ? "admin"
        : "superadmin";

    const action = newRole === "superadmin"
        ? "promover para superadministrador"
        : "rebaixar para administrador comum";

    if (!confirm(`Deseja realmente ${action}?`)) {
        return;
    }

    try {
        await apiRequest(`/admins/${id}/role`, {
            method: "PATCH",
            body: JSON.stringify({
                role: newRole
            })
        });

        showMessage("Permissão atualizada com sucesso.");

        await loadAdmins();

    } catch (error) {
        showMessage(error.message, "error");
    }
}

/* ============================================================
   EDITAR ADMINISTRADOR COMUM
   ============================================================ */

   async function editAdmin(id) {
    const admin = adminsCache.find(
        item => Number(item.id) === Number(id)
    );

    if (!admin || admin.role !== "admin") {
        showMessage("Administrador comum não encontrado.", "error");
        return;
    }

    const name = prompt(
        "Nome do administrador:",
        admin.name || ""
    );

    if (name === null) return;

    const email = prompt(
        "E-mail do administrador:",
        admin.email || ""
    );

    if (email === null) return;

    const password = prompt(
        "Nova senha (mínimo 8 caracteres).\n" +
        "Deixe em branco para manter a senha atual:"
    );

    if (password === null) return;

    const payload = {
        name: name.trim(),
        email: email.trim()
    };

    if (password.trim()) {
        payload.password = password;
    }

    try {
        const result = await apiRequest(`/admins/${id}`, {
            method: "PATCH",
            body: JSON.stringify(payload)
        });

        showMessage(
            result.message || "Administrador atualizado com sucesso."
        );

        await loadAdmins();

    } catch (error) {
        showMessage(error.message, "error");
    }
}

/* ============================================================
   EXCLUIR ADMINISTRADOR COMUM
   ============================================================ */

async function deleteAdmin(id) {
    const admin = adminsCache.find(
        item => Number(item.id) === Number(id)
    );

    if (!admin || admin.role !== "admin") {
        showMessage("Administrador comum não encontrado.", "error");
        return;
    }

    const confirmed = confirm(
        `ATENÇÃO!\n\n` +
        `Deseja realmente excluir este administrador?\n\n` +
        `Nome: ${admin.name}\n` +
        `E-mail: ${admin.email}\n\n` +
        `O registro da exclusão será preservado na auditoria.`
    );

    if (!confirmed) return;

    try {
        const result = await apiRequest(`/admins/${id}`, {
            method: "DELETE"
        });

        showMessage(
            result.message || "Administrador excluído com sucesso."
        );

        await loadAdmins();

    } catch (error) {
        showMessage(error.message, "error");
    }
}
/* ============================================================
   EVENTOS
   ============================================================ */

$("login-form").addEventListener("submit", async event => {
    event.preventDefault();

    const email = $("login-email").value.trim();
    const password = $("login-password").value;

    setLoginMessage("Verificando acesso...");

    try {
        await login(email, password);
        $("login-password").value = "";
    } catch (error) {
        setLoginMessage(error.message);
    }
});

$("logout-button").addEventListener("click", () => {
    logout();
});

document.querySelectorAll(".nav-link").forEach(button => {
    button.addEventListener("click", () => {
        showSection(button.dataset.section);
    });
});

$("refresh-button").addEventListener("click", async () => {
    const active = document.querySelector(".nav-link.active")?.dataset.section;
    showMessage("Atualizando dados...");
    showSection(active || "dashboard");
});

$("load-sellers").addEventListener("click", loadSellers);
$("load-products").addEventListener("click", loadProducts);
$("load-orders").addEventListener("click", loadOrders);
$("load-cycles").addEventListener("click", loadCycles);
$("load-audit").addEventListener("click", loadAudit);

$("load-admins")?.addEventListener("click", loadAdmins);

$("admin-create-form")?.addEventListener(
    "submit",
    createAdmin
);

$("commission-form").addEventListener("submit", saveCommission);
$("promotion-form")?.addEventListener("submit", savePromotions);
$("product-form").addEventListener("submit", saveProduct);

$("close-product-dialog").addEventListener("click", () => {
    $("product-dialog").close();
});

$("cancel-product-edit").addEventListener("click", () => {
    $("product-dialog").close();
});

document.addEventListener("click", event => {
    const button = event.target.closest("[data-action]");

    if (!button) return;

    const action = button.dataset.action;
    const id = Number(button.dataset.id);

    if (action === "seller-products") {
        $("products-seller").value = String(id);
        showSection("products");
        loadProducts();
    }

    if (action === "seller-block") {
        toggleSellerBlock(id);
        return;
    }

    if (action === "seller-delete") {
        deleteSeller(id);
        return;
    }

    if (action === "edit-product") {
        openProductEditor(id);
    }

    if (action === "order-details") {
        showOrderDetails(id);
    }

    if (action === "cancel-order") {
        cancelOrder(id);
    }

    if (action === "hide-order") {
        hideOrder(id);
    }

    if (action === "cycle-details") {
        loadCycleDetails(id);
    }

    if (action === "close-cycle") {
        closeCycle(id);
    }

    if (action === "print-cycle") {
        if (currentCycle?.cycle?.id === id) {
            printCycleReport();
        } else {
            loadCycleDetails(id).then(printCycleReport);
        }
    }

    if (action === "mark-printed") {
        markCyclePrinted(id);
    }

    if (action === "start-next-cycle") {
    startNextCycle(id);
}

    if (action === "audit-details") {
        showAuditDetails(id);
    }
    if (action === "admin-toggle-status") {
        toggleAdminStatus(id);
        return;
    }
    
    if (action === "admin-toggle-role") {
        toggleAdminRole(id);
        return;
    }

    if (action === "admin-edit") {
        editAdmin(id);
        return;
    }

    if (action === "admin-delete") {
        deleteAdmin(id);
        return;
    }

});

/* ============================================================
   INICIALIZAÇÃO
   ============================================================ */

async function initialize() {
    if (!adminToken) {
        setAuthenticated(false);
        return;
    }

    try {
        setAuthenticated(true);
        await loadMe();
        await loadDashboard();
    } catch {
        logout(false);
        setLoginMessage("Entre novamente para acessar o painel.");
    }
}

initialize();

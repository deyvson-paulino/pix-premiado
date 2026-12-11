
"use strict";

/* ============================================================
   PIX PLATAFORMA — PAINEL DO VENDEDOR
   ============================================================ */

const API_URL = "https://choice-originally-finding-horizontal.trycloudflare.com";
// const API_URL = window.location.origin;

const token = localStorage.getItem("sellerToken");

let sellerData = {};
let products = [];
let orders = [];

let loadingProducts = false;
let loadingOrders = false;
let reservationTimer = null;

try {
    sellerData = JSON.parse(localStorage.getItem("sellerData") || "{}");
} catch {
    sellerData = {};
}

const $ = id => document.getElementById(id);

const COMMISSION_LIMIT_CENTS = 356900;
const COMMISSION_BELOW_RATE = 0.05;
const COMMISSION_ABOVE_RATE = 0.10;

/* ============================================================
   FORMATAÇÃO E UTILITÁRIOS
   ============================================================ */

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

/* ============================================================
   AUTENTICAÇÃO
   ============================================================ */

function requireLogin() {
    if (!token) {
        window.location.href = "entrar.html";
        return false;
    }

    return true;
}

if (!requireLogin()) {
    throw new Error("Sessão não autenticada.");
}

/* ============================================================
   API
   ============================================================ */

async function apiRequest(endpoint, options = {}) {
    const response = await fetch(`${API_URL}${endpoint}`, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`,
            ...(options.headers || {})
        }
    });

    const result = await response.json().catch(() => ({}));

    if (response.status === 401) {
        logout();
        throw new Error("Sua sessão expirou. Entre novamente.");
    }

    if (!response.ok) {
        throw new Error(
            result.error ||
            result.message ||
            "Erro ao comunicar com o servidor."
        );
    }

    return result;
}

/* ============================================================
   VENDEDOR E LOJA
   ============================================================ */

if ($("seller-name")) {
    $("seller-name").textContent =
        sellerData.name ||
        sellerData.storeName ||
        sellerData.email ||
        "Vendedor";
}

const storeSlug = sellerData.slug || sellerData.storeSlug || "";
const storeLink = $("public-store-link");

if (storeLink) {
    if (storeSlug) {
        storeLink.href = `index.html?loja=${encodeURIComponent(storeSlug)}`;
    } else {
        storeLink.addEventListener("click", event => {
            event.preventDefault();
            alert("Endereço da loja não encontrado.");
        });
    }
}

/* ============================================================
   SAIR
   ============================================================ */

function logout() {
    localStorage.removeItem("sellerToken");
    localStorage.removeItem("sellerData");
    window.location.href = "entrar.html";
}

$("logout-button")?.addEventListener("click", logout);

/* ============================================================
   NAVEGAÇÃO
   ============================================================ */

document.querySelectorAll(".sidebar nav button[data-section]")
    .forEach(button => {
        button.addEventListener("click", () => {
            openSection(button.dataset.section);
        });
    });

function openSection(sectionName) {
    document.querySelectorAll(".section").forEach(section => {
        section.classList.remove("active");
    });

    document.querySelectorAll(".sidebar nav button").forEach(button => {
        button.classList.remove("active");
    });

    const section = $(`section-${sectionName}`);

    const button = document.querySelector(
        `[data-section="${sectionName}"]`
    );

    if (!section || !button) return;

    section.classList.add("active");
    button.classList.add("active");

    const titles = {
        overview: "Visão geral",
        products: "Meu catálogo",
        orders: "Meus pedidos"
    };

    if ($("page-title")) {
        $("page-title").textContent = titles[sectionName] || "Painel";
    }

    if (sectionName === "products") loadProducts();
    if (sectionName === "orders") loadOrders();
}

/* ============================================================
   PRODUTOS
   ============================================================ */

async function loadProducts() {
    if (loadingProducts) return;

    loadingProducts = true;

    try {
        const result = await apiRequest("/api/products");

        products = Array.isArray(result.products)
            ? result.products
            : [];

        renderProducts();
        updateDashboard();

    } catch (error) {
        if ($("products-table")) {
            $("products-table").innerHTML = `
                <p class="empty-state">${escapeHTML(error.message)}</p>
            `;
        }
    } finally {
        loadingProducts = false;
    }
}

function getProductStatus(product) {
    const status = String(product.status || "").toLowerCase();

    const statuses = {
        available: {
            label: "Disponível",
            className: "disponivel"
        },
        reserved: {
            label: "Reservado",
            className: "pendente"
        },
        sold: {
            label: "Vendido",
            className: "vendido"
        }
    };

    return statuses[status] || {
        label: "Indefinido",
        className: "pendente"
    };
}

function updateReservationTimers() {
    let expired = false;

    document.querySelectorAll("[data-reserved-until]").forEach(element => {
        const expiration = Number(element.dataset.reservedUntil);

        const remaining = Math.max(
            0,
            Math.ceil((expiration - Date.now()) / 1000)
        );

        if (remaining <= 0) {
            element.textContent = "Atualizando reserva...";
            expired = true;
            return;
        }

        const minutes = Math.floor(remaining / 60);
        const seconds = remaining % 60;

        element.textContent =
            `Expira em ${minutes}m ${String(seconds).padStart(2, "0")}s`;
    });

    if (expired && !loadingProducts) {
        loadProducts();
    }
}

function startReservationTimer() {
    if (reservationTimer) {
        clearInterval(reservationTimer);
        reservationTimer = null;
    }

    updateReservationTimers();

    const hasReservations = products.some(product =>
        product.status === "reserved" &&
        Number(product.reserved_until) > 0
    );

    if (hasReservations) {
        reservationTimer = setInterval(updateReservationTimers, 1000);
    }
}

function renderProducts() {
    const container = $("products-table");

    if (!container) return;

    if (!products.length) {
        container.innerHTML = `
            <p class="empty-state">
                Nenhum produto encontrado no catálogo.
            </p>
        `;
        return;
    }

    const available = products.filter(
        p => p.status === "available"
    ).length;

    const reserved = products.filter(
        p => p.status === "reserved"
    ).length;

    const sold = products.filter(
        p => p.status === "sold"
    ).length;

    const rows = products.map(product => {
        const number = String(
            Number(product.product_number || 0)
        ).padStart(3, "0");

        const status = getProductStatus(product);

        const reservationInfo =
            product.status === "reserved" && product.reserved_until
                ? `
                    <small class="reservation-countdown"
                        data-reserved-until="${Number(product.reserved_until)}">
                        Calculando...
                    </small>
                `
                : "";

        return `
            <tr>
                <td>${escapeHTML(number)}</td>

                <td>
                    ${escapeHTML(product.name || `Produto ${number}`)}
                </td>

                <td>${money(product.price_cents)}</td>

                <td>
                    <span class="status ${status.className}">
                        ${status.label}
                    </span>

                    ${reservationInfo}
                </td>
            </tr>
        `;
    }).join("");

    container.innerHTML = `
        <div class="catalog-info">
            <p>
                Produtos com preços definidos exclusivamente pela plataforma.
            </p>

            <div class="catalog-summary">
                <div>
                    <strong>${products.length}</strong>
                    <span>Total</span>
                </div>

                <div>
                    <strong>${available}</strong>
                    <span>Disponíveis</span>
                </div>

                <div>
                    <strong>${reserved}</strong>
                    <span>Reservados</span>
                </div>

                <div>
                    <strong>${sold}</strong>
                    <span>Vendidos</span>
                </div>
            </div>
        </div>

        <div class="table-responsive">
            <table>
                <thead>
                    <tr>
                        <th>Número</th>
                        <th>Produto</th>
                        <th>Preço</th>
                        <th>Situação</th>
                    </tr>
                </thead>

                <tbody>${rows}</tbody>
            </table>
        </div>
    `;

    startReservationTimer();
}

/* ============================================================
   PEDIDOS
   ============================================================ */

async function loadOrders() {
    if (loadingOrders) return;

    loadingOrders = true;

    try {
        const result = await apiRequest("/api/orders");

        orders = Array.isArray(result.orders)
            ? result.orders
            : Array.isArray(result)
                ? result
                : [];

        renderOrders();
        renderRecentOrders();
        renderTopCustomers();
        updateDashboard();

    } catch (error) {
        if ($("orders-table")) {
            $("orders-table").innerHTML = `
                <p class="empty-state">
                    ${escapeHTML(error.message)}
                </p>
            `;
        }
    } finally {
        loadingOrders = false;
    }
}

function getOrderStatus(order) {
    return String(
        order.payment_status ||
        order.status ||
        "pending"
    ).toLowerCase();
}

function statusLabel(status) {
    return {
        pending: "Pendente",
        paid: "Pago",
        cancelled: "Cancelado"
    }[status] || status;
}

function statusClass(status) {
    if (status === "paid") return "pago";
    if (status === "cancelled") return "cancelado";

    return "pendente";
}

/* ============================================================
   VALORES DOS PEDIDOS
   ============================================================ */

/*
 * Os valores da API são armazenados em centavos.
 * Não converter para reais antes de fazer os cálculos.
 */

function getOrderTotalCents(order) {
    const value = Number(order.total_cents ?? 0);

    return Number.isFinite(value)
        ? Math.max(0, Math.round(value))
        : 0;
}

function getOrderTotal(order) {
    return money(getOrderTotalCents(order));
}

function getCustomerName(order) {
    return order.customer_name ||
        order.customerName ||
        "Cliente";
}

function getCustomerPhone(order) {
    return order.customer_phone ||
        order.customerPhone ||
        "";
}

/* ============================================================
   DATAS E HORÁRIOS
   ============================================================ */

/*
 * O SQLite utiliza o formato:
 * YYYY-MM-DD HH:mm:ss
 *
 * CURRENT_TIMESTAMP retorna UTC.
 * Por isso, acrescentamos Z para informar ao JavaScript
 * que a data recebida está em UTC.
 */

function parseOrderDate(value) {
    if (!value) return null;

    const raw = String(value).trim();

    let date;

    const sqliteDatePattern =
        /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;

    if (sqliteDatePattern.test(raw)) {
        date = new Date(raw.replace(" ", "T") + "Z");
    } else {
        date = new Date(raw);
    }

    if (Number.isNaN(date.getTime())) {
        return null;
    }

    return date;
}

function formatOrderDate(value) {
    if (!value) {
        return "Data não informada";
    }

    const date = parseOrderDate(value);

    if (!date) {
        return String(value);
    }

    return date.toLocaleString("pt-BR", {
        timeZone: "America/Recife",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
    });
}

/* ============================================================
   PAGAMENTO
   ============================================================ */

function getPaymentMethod(order) {
    const method = String(
        order.payment_method ||
        order.paymentMethod ||
        ""
    ).toLowerCase();

    if (method === "pix") return "PIX";
    if (method === "cash") return "Dinheiro";

    return "Não informado";
}

function renderOrderItems(order) {
    const items = Array.isArray(order.items)
        ? order.items
        : [];

    if (!items.length) {
        return `
            <span class="empty-state">
                Nenhum produto registrado neste pedido.
            </span>
        `;
    }

    return `
        <div class="order-products">
            ${items.map(item => {
                const name = item.product_name || "Produto";

                const quantity = Math.max(
                    1,
                    Number(item.quantity || 1)
                );

                const unitPrice = Number(
                    item.unit_price_cents || 0
                );

                const subtotal = unitPrice * quantity;

                return `
                    <div class="order-product">
                        <div>
                            <strong>${escapeHTML(name)}</strong>
                            <small>Quantidade: ${quantity}</small>
                        </div>

                        <div class="order-product-price">
                            ${money(unitPrice)} cada
                            <strong>${money(subtotal)}</strong>
                        </div>
                    </div>
                `;
            }).join("")}
        </div>
    `;
}

function findOrderById(id) {
    return orders.find(
        order => String(order.id) === String(id)
    );
}

/* ============================================================
   CÁLCULO FINANCEIRO
   ============================================================ */

/*
 * Regra:
 * Até R$ 3.569,00 inclusive: 5%.
 * Acima de R$ 3.569,00: 10%.
 *
 * A faixa é determinada pelo faturamento bruto acumulado
 * dos pedidos pagos do vendedor.
 */

function calculateFinancialSummary() {
    const paidOrders = orders.filter(order =>
        getOrderStatus(order) === "paid"
    );

    const pendingOrders = orders.filter(order =>
        getOrderStatus(order) === "pending"
    );

    const grossCents = paidOrders.reduce(
        (total, order) => total + getOrderTotalCents(order),
        0
    );

    const pendingCents = pendingOrders.reduce(
        (total, order) => total + getOrderTotalCents(order),
        0
    );

    const commissionRate =
        grossCents > COMMISSION_LIMIT_CENTS
            ? COMMISSION_ABOVE_RATE
            : COMMISSION_BELOW_RATE;

    const commissionCents = Math.round(
        grossCents * commissionRate
    );

    const netCents = grossCents - commissionCents;

    const averageTicketCents = paidOrders.length
        ? Math.round(grossCents / paidOrders.length)
        : 0;

    return {
        paidCount: paidOrders.length,
        pendingCount: pendingOrders.length,
        grossCents,
        commissionRate,
        commissionCents,
        netCents,
        pendingCents,
        averageTicketCents
    };
}

function renderFinancialSummary() {
    const summary = calculateFinancialSummary();

    if ($("gross-sales")) {
        $("gross-sales").textContent =
            money(summary.grossCents);
    }

    if ($("platform-commission")) {
        $("platform-commission").textContent =
            money(summary.commissionCents);
    }

    if ($("net-sales")) {
        $("net-sales").textContent =
            money(summary.netCents);
    }

    if ($("average-ticket")) {
        $("average-ticket").textContent =
            money(summary.averageTicketCents);
    }

    if ($("pending-sales")) {
        $("pending-sales").textContent =
            money(summary.pendingCents);
    }

    if ($("commission-rate")) {
        $("commission-rate").textContent =
            `Taxa aplicada: ${(summary.commissionRate * 100).toFixed(0)}%`;
    }

    if ($("commission-explanation")) {
        $("commission-explanation").textContent =
            summary.grossCents > COMMISSION_LIMIT_CENTS
                ? "Seu faturamento bruto ultrapassou R$ 3.569,00. A comissão aplicada ao total bruto é de 10%."
                : "Seu faturamento bruto está em até R$ 3.569,00. A comissão aplicada ao total bruto é de 5%.";
    }
}

/* ============================================================
   WHATSAPP
   ============================================================ */

function normalizeWhatsAppPhone(phone) {
    let digits = String(phone || "").replace(/\D/g, "");

    if (!digits) return "";

    if (digits.length === 10 || digits.length === 11) {
        digits = "55" + digits;
    }

    if (
        digits.startsWith("55") &&
        (digits.length === 12 || digits.length === 13)
    ) {
        return digits;
    }

    return "";
}

function createWhatsAppMessage(order) {
    const items = Array.isArray(order.items)
        ? order.items
        : [];

    const lines = items.map(item => {
        const name = item.product_name || "Produto";

        const quantity = Math.max(
            1,
            Number(item.quantity || 1)
        );

        const subtotal =
            Number(item.unit_price_cents || 0) * quantity;

        return `• ${name} | Qtd: ${quantity} | ${money(subtotal)}`;
    });

    const status = getOrderStatus(order);

    const paymentStatus = status === "paid"
        ? "Pagamento confirmado"
        : status === "cancelled"
            ? "Pedido cancelado"
            : "Aguardando confirmação do pagamento";

    const storeName =
        sellerData.storeName ||
        sellerData.name ||
        "Nossa loja";

    return [
        `Olá, ${getCustomerName(order)}!`,
        "",
        `Aqui estão as informações do seu pedido na ${storeName}.`,
        "",
        `*PEDIDO #${order.id}*`,
        `Data: ${formatOrderDate(order.created_at)}`,
        "",
        "*PRODUTOS:*",
        ...(lines.length ? lines : ["Nenhum produto informado."]),
        "",
        `*TOTAL: ${getOrderTotal(order)}*`,
        `Pagamento: ${getPaymentMethod(order)}`,
        `Situação: ${paymentStatus}`,
        "",
        "Obrigado pela preferência!"
    ].join("\n");
}

function sendOrderWhatsApp(order) {
    const phone = normalizeWhatsAppPhone(
        getCustomerPhone(order)
    );

    if (!phone) {
        alert("O número do cliente não foi informado corretamente.");
        return;
    }

    const url =
        `https://wa.me/${phone}?text=${encodeURIComponent(createWhatsAppMessage(order))}`;

    const whatsappWindow = window.open(url, "_blank");

    if (!whatsappWindow) {
        alert(
            "O navegador bloqueou a abertura do WhatsApp. Permita pop-ups."
        );
    }
}

/* ============================================================
   IMPRESSÃO DE PEDIDO
   ============================================================ */

function printOrder(order) {
    const printWindow = window.open("", "_blank");

    if (!printWindow) {
        alert(
            "O navegador bloqueou a janela de impressão. Permita pop-ups."
        );
        return;
    }

    const items = Array.isArray(order.items)
        ? order.items
        : [];

    const productsHTML = items.length
        ? items.map(item => {
            const name = item.product_name || "Produto";

            const quantity = Math.max(
                1,
                Number(item.quantity || 1)
            );

            const unitPrice = Number(
                item.unit_price_cents || 0
            );

            const subtotal = unitPrice * quantity;

            return `
                <tr>
                    <td>${escapeHTML(name)}</td>
                    <td>${quantity}</td>
                    <td>${money(unitPrice)}</td>
                    <td>${money(subtotal)}</td>
                </tr>
            `;
        }).join("")
        : `
            <tr>
                <td colspan="4">Nenhum produto informado.</td>
            </tr>
        `;

    const status = getOrderStatus(order);

    const storeName =
        sellerData.storeName ||
        sellerData.name ||
        "Minha Loja";

    const html = `
        <!DOCTYPE html>
        <html lang="pt-BR">
        <head>
            <meta charset="UTF-8">
            <title>Pedido #${escapeHTML(order.id)}</title>

            <style>
                * {
                    box-sizing: border-box;
                }

                body {
                    font-family: Arial, sans-serif;
                    color: #222;
                    margin: 30px;
                    font-size: 14px;
                }

                .receipt {
                    max-width: 750px;
                    margin: auto;
                }

                .header {
                    text-align: center;
                    border-bottom: 2px solid #222;
                    padding-bottom: 15px;
                    margin-bottom: 20px;
                }

                .header h1 {
                    margin: 0 0 8px;
                }

                .order-number {
                    font-size: 22px;
                    font-weight: bold;
                    margin: 20px 0 5px;
                }

                .info {
                    margin: 20px 0;
                    line-height: 1.9;
                }

                table {
                    width: 100%;
                    border-collapse: collapse;
                    margin-top: 15px;
                }

                th, td {
                    border: 1px solid #ccc;
                    padding: 10px;
                    text-align: left;
                }

                th {
                    background: #eee;
                }

                .total {
                    text-align: right;
                    font-size: 22px;
                    font-weight: bold;
                    margin-top: 20px;
                }

                .payment {
                    margin-top: 20px;
                    padding: 12px;
                    border: 1px solid #ccc;
                }

                .footer {
                    text-align: center;
                    margin-top: 40px;
                    border-top: 1px solid #ccc;
                    padding-top: 15px;
                }

                @media print {
                    body {
                        margin: 10mm;
                    }
                }
            </style>
        </head>

        <body>
            <main class="receipt">

                <header class="header">
                    <h1>${escapeHTML(storeName)}</h1>
                    <p>Comprovante do pedido</p>
                </header>

                <div class="order-number">
                    PEDIDO #${escapeHTML(order.id)}
                </div>

                <div>
                    Data: ${escapeHTML(formatOrderDate(order.created_at))}
                </div>

                <section class="info">
                    <strong>INFORMAÇÕES DO CLIENTE</strong><br>

                    Cliente:
                    ${escapeHTML(getCustomerName(order))}<br>

                    WhatsApp:
                    ${escapeHTML(getCustomerPhone(order) || "Não informado")}<br>

                    Forma de pagamento:
                    ${escapeHTML(getPaymentMethod(order))}
                </section>

                <strong>PRODUTOS DO PEDIDO</strong>

                <table>
                    <thead>
                        <tr>
                            <th>Produto</th>
                            <th>Qtd.</th>
                            <th>Valor unitário</th>
                            <th>Subtotal</th>
                        </tr>
                    </thead>

                    <tbody>${productsHTML}</tbody>
                </table>

                <div class="total">
                    TOTAL: ${escapeHTML(getOrderTotal(order))}
                </div>

                <div class="payment">
                    <strong>Situação do pagamento:</strong>
                    ${escapeHTML(statusLabel(status))}

                    <p>
                        ${
                            status === "paid"
                                ? "Pagamento confirmado pelo vendedor."
                                : status === "pending"
                                    ? "Pagamento ainda não confirmado."
                                    : "Este pedido foi cancelado."
                        }
                    </p>
                </div>

                <footer class="footer">
                    Obrigado pela preferência!<br>
                    ${escapeHTML(storeName)}
                </footer>

            </main>

            <script>
                window.onload = function() {
                    window.focus();
                    window.print();
                };
            <\/script>
        </body>
        </html>
    `;

    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
}

/* ============================================================
   EXIBIR PEDIDOS
   ============================================================ */

function renderOrders() {
    const container = $("orders-table");

    if (!container) return;

    if (!orders.length) {
        container.innerHTML = `
            <p class="empty-state">Nenhum pedido recebido.</p>
        `;
        return;
    }

    // Ordenar os pedidos pela data real, mais recente primeiro.
    const sortedOrders = [...orders].sort((a, b) => {
        const dateA = parseOrderDate(a.created_at)?.getTime() || 0;
        const dateB = parseOrderDate(b.created_at)?.getTime() || 0;

        return dateB - dateA;
    });

    const cards = sortedOrders.map(order => {
        const status = getOrderStatus(order);
        const id = order.id;

        const canUpdate = status === "pending";

        const customerName = getCustomerName(order);
        const customerPhone = getCustomerPhone(order);

        const phoneAvailable = Boolean(
            normalizeWhatsAppPhone(customerPhone)
        );

        const actions = canUpdate
            ? `
                <button type="button"
                    class="secondary-button"
                    data-order-action="paid"
                    data-id="${escapeHTML(id)}">
                    Confirmar pagamento
                </button>

                <button type="button"
                    class="danger-button"
                    data-order-action="cancelled"
                    data-id="${escapeHTML(id)}">
                    Cancelar pedido
                </button>
            `
            : `
                <span class="order-finished">
                    Pedido finalizado
                </span>
            `;

        return `
            <article class="customer-order">

                <div class="customer-order-header">
                    <div>
                        <h3>Pedido #${escapeHTML(id)}</h3>

                        <small>
                            ${escapeHTML(formatOrderDate(order.created_at))}
                        </small>
                    </div>

                    <span class="status ${statusClass(status)}">
                        ${escapeHTML(statusLabel(status))}
                    </span>
                </div>

                <div class="customer-information">

                    <div>
                        <small>Cliente</small>
                        <strong>${escapeHTML(customerName)}</strong>
                    </div>

                    <div>
                        <small>WhatsApp</small>
                        <strong>
                            ${escapeHTML(customerPhone || "Não informado")}
                        </strong>
                    </div>

                    <div>
                        <small>Forma de pagamento</small>
                        <strong>
                            ${escapeHTML(getPaymentMethod(order))}
                        </strong>
                    </div>

                </div>

                <div class="customer-purchased-products">
                    <h4>Produtos comprados</h4>
                    ${renderOrderItems(order)}
                </div>

                <div class="customer-order-footer">

                    <div>
                        <small>Total do pedido</small>

                        <strong class="order-total">
                            ${getOrderTotal(order)}
                        </strong>
                    </div>

                    <div class="order-actions">

                        <button type="button"
                            class="secondary-button"
                            data-order-action="print"
                            data-id="${escapeHTML(id)}">
                            🖨️ Imprimir
                        </button>

                        <button type="button"
                            class="secondary-button"
                            data-order-action="whatsapp"
                            data-id="${escapeHTML(id)}"
                            ${phoneAvailable ? "" : "disabled"}
                            title="${phoneAvailable
                                ? "Enviar pelo WhatsApp"
                                : "WhatsApp não informado ou inválido"}">
                            💬 WhatsApp
                        </button>

                        ${actions}

                    </div>
                </div>

            </article>
        `;
    }).join("");

    container.innerHTML = `
        <div class="customer-orders-list">
            ${cards}
        </div>
    `;
}

/* ============================================================
   RANKING DOS 3 MELHORES CLIENTES
   ============================================================ */

function renderTopCustomers() {
    const container = $("top-customers");

    if (!container) return;

    const customers = new Map();

    orders.forEach(order => {
        if (getOrderStatus(order) !== "paid") return;

        const name = getCustomerName(order);
        const phone = getCustomerPhone(order);

        const phoneKey = String(phone || "").replace(/\D/g, "");

        const key = phoneKey
            ? `phone:${phoneKey}`
            : `name:${name.trim().toLowerCase()}`;

        if (!customers.has(key)) {
            customers.set(key, {
                name,
                phone,
                total: 0,
                purchases: 0
            });
        }

        const customer = customers.get(key);

        customer.total += getOrderTotalCents(order);
        customer.purchases++;
    });

    const ranking = [...customers.values()]
        .sort((a, b) => b.total - a.total)
        .slice(0, 3);

    if (!ranking.length) {
        container.innerHTML = `
            <p class="empty-state">
                Ainda não existem compras pagas para formar o ranking.
            </p>
        `;
        return;
    }

    container.innerHTML = `
        <div class="top-customers-list">

            ${ranking.map((customer, index) => `
                <div class="top-customer">

                    <div class="ranking-position">
                        ${index + 1}º
                    </div>

                    <div class="ranking-customer-info">
                        <strong>
                            ${escapeHTML(customer.name)}
                        </strong>

                        <small>
                            ${escapeHTML(customer.phone || "Sem WhatsApp")}
                            · ${customer.purchases}
                            ${customer.purchases === 1 ? "compra" : "compras"}
                        </small>
                    </div>

                    <strong class="ranking-value">
                        ${money(customer.total)}
                    </strong>

                </div>
            `).join("")}

        </div>
    `;
}

/* ============================================================
   EVENTOS DOS PEDIDOS
   ============================================================ */

$("orders-table")?.addEventListener("click", async event => {
    const button = event.target.closest(
        "button[data-order-action]"
    );

    if (!button || button.disabled) return;

    const id = button.dataset.id;
    const action = button.dataset.orderAction;

    if (!id) return;

    const order = findOrderById(id);

    if (!order) {
        alert("Pedido não encontrado. Atualize a página.");
        return;
    }

    if (action === "print") {
        printOrder(order);
        return;
    }

    if (action === "whatsapp") {
        sendOrderWhatsApp(order);
        return;
    }

    if (action === "paid") {
        if (!confirm(
            "Confirma que recebeu o pagamento deste pedido?"
        )) {
            return;
        }
    } else if (action === "cancelled") {
        if (!confirm(
            "Deseja cancelar este pedido e liberar os produtos?"
        )) {
            return;
        }
    } else {
        return;
    }

    button.disabled = true;

    try {
        await apiRequest(
            `/api/orders/${encodeURIComponent(id)}/payment`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    status: action
                })
            }
        );

        alert(
            action === "paid"
                ? "Pagamento confirmado. Produtos marcados como vendidos."
                : "Pedido cancelado."
        );

        await Promise.all([
            loadOrders(),
            loadProducts()
        ]);

    } catch (error) {
        alert(error.message);
        button.disabled = false;
    }
});

/* ============================================================
   PEDIDOS RECENTES
   ============================================================ */

function renderRecentOrders() {
    const container = $("recent-orders");

    if (!container) return;

    // Ordenar corretamente usando a mesma função de datas.
    const recent = [...orders]
        .sort((a, b) => {
            const dateA = parseOrderDate(a.created_at)?.getTime() || 0;
            const dateB = parseOrderDate(b.created_at)?.getTime() || 0;

            return dateB - dateA;
        })
        .slice(0, 5);

    if (!recent.length) {
        container.innerHTML = `
            <p class="empty-state">
                Nenhum pedido recebido.
            </p>
        `;
        return;
    }

    container.innerHTML = `
        <div class="table-responsive">

            <table>
                <thead>
                    <tr>
                        <th>Pedido</th>
                        <th>Cliente</th>
                        <th>Valor</th>
                        <th>Status</th>
                    </tr>
                </thead>

                <tbody>
                    ${recent.map(order => {
                        const status = getOrderStatus(order);

                        return `
                            <tr>
                                <td>#${escapeHTML(order.id)}</td>

                                <td>
                                    ${escapeHTML(getCustomerName(order))}
                                </td>

                                <td>
                                    ${getOrderTotal(order)}
                                </td>

                                <td>
                                    <span class="status ${statusClass(status)}">
                                        ${escapeHTML(statusLabel(status))}
                                    </span>
                                </td>
                            </tr>
                        `;
                    }).join("")}
                </tbody>
            </table>

        </div>
    `;
}

/* ============================================================
   INDICADORES DO PAINEL
   ============================================================ */

function updateDashboard() {
    const available = products.filter(
        p => p.status === "available"
    ).length;

    const reserved = products.filter(
        p => p.status === "reserved"
    ).length;

    const sold = products.filter(
        p => p.status === "sold"
    ).length;

    if ($("total-products")) {
        $("total-products").textContent = products.length;
    }

    if ($("available-products")) {
        $("available-products").textContent = available;
    }

    if ($("reserved-products")) {
        $("reserved-products").textContent = reserved;
    }

    if ($("sold-products")) {
        $("sold-products").textContent = sold;
    }

    if ($("total-orders")) {
        $("total-orders").textContent = orders.length;
    }

    const pending = orders.filter(order =>
        getOrderStatus(order) === "pending"
    );

    const paid = orders.filter(order =>
        getOrderStatus(order) === "paid"
    );

    if ($("pending-orders")) {
        $("pending-orders").textContent = pending.length;
    }

    if ($("paid-orders")) {
        $("paid-orders").textContent = paid.length;
    }

    renderFinancialSummary();
}

/* ============================================================
   ATUALIZAÇÃO MANUAL
   ============================================================ */

if ($("refresh-button")) {
    $("refresh-button").addEventListener("click", async () => {
        await Promise.all([
            loadProducts(),
            loadOrders()
        ]);
    });
}

/* ============================================================
   INICIALIZAÇÃO
   ============================================================ */

async function initializeDashboard() {
    await Promise.all([
        loadProducts(),
        loadOrders()
    ]);
}

initializeDashboard();

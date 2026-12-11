
"use strict";

// ============================================================
// 1. CONFIGURAÇÕES
// ============================================================

const $ = id => document.getElementById(id);

const s = {
    slug: "",
    products: [],
    cart: [],
    loading: false,
    checkingOut: false
};

const RESERVATION_MINUTES = 15;

const brl = cents =>
    (cents / 100).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL"
    });

// ============================================================
// 2. REQUISIÇÕES
// ============================================================

const API_BASE = "https://choice-originally-finding-horizontal.trycloudflare.com";

async function api(url, options = {}) {
    const apiUrl = new URL(url, API_BASE).toString();
    const response = await fetch(apiUrl, options);
    
    /*async function api(url, options = {}) {
    const response = await fetch(url, options);*/

    let data;

    try {
        data = await response.json();
    } catch {
        data = {};
    }

    if (!response.ok) {
        throw new Error(
            data.error || "Não foi possível concluir a operação."
        );
    }

    return data;
}

function jsonOptions(data) {
    return {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(data)
    };
}

// ============================================================
// 3. CARREGAR LOJA
// ============================================================

async function loadStore() {
    if (!s.slug) return;

    const data = await api(
        `/api/store/${encodeURIComponent(s.slug)}/products`
    );

    s.products = data.products || [];

    $("title").textContent = data.seller.name;
    $("status").textContent = `Loja: ${s.slug}`;

    renderProducts();
}

$("open").onclick = async () => {
    const slug = $("slug").value.trim();

    if (!slug) {
        $("status").textContent = "Informe o endereço da loja.";
        return;
    }

    $("open").disabled = true;
    $("status").textContent = "Carregando loja...";

    try {
        // Libera os dados antigos do carrinho visual.
        s.cart = [];
        s.products = [];
        s.slug = slug;

        renderCart();

        await loadStore();

        $("message").textContent = "";

    } catch (error) {
        s.slug = "";
        $("status").textContent = error.message;
    } finally {
        $("open").disabled = false;
    }
};

// ============================================================
// 4. MOSTRAR PRODUTOS
// ============================================================

function renderProducts() {
    const container = $("products");

    container.replaceChildren();

    if (!s.products.length) {
        const empty = document.createElement("p");
        empty.textContent = "Nenhum produto disponível no momento.";
        container.append(empty);
        return;
    }

    s.products.forEach(product => {
        const card = document.createElement("article");
        card.className = "product";

        const title = document.createElement("h3");
        title.textContent = product.name;

        const description = document.createElement("p");
        description.textContent = product.description || "";

        const price = document.createElement("div");
        price.className = "price";
        price.textContent = brl(Number(product.price_cents));

        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Adicionar";

        button.onclick = () => reserveProduct(product, button);

        card.append(
            title,
            description,
            price,
            button
        );

        container.append(card);
    });
}

// ============================================================
// 5. RESERVAR PRODUTO NO SERVIDOR
// ============================================================

async function reserveProduct(product, button) {
    if (button.disabled) return;

    button.disabled = true;
    button.textContent = "Reservando...";

    try {
        const data = await api(
            `/api/store/${encodeURIComponent(s.slug)}/reservations`,
            jsonOptions({
                productId: product.id
            })
        );

        // Evita duplicidade no carrinho.
        const alreadyAdded = s.cart.some(
            item => item.id === product.id
        );

        if (alreadyAdded) {
            throw new Error("Este produto já está no carrinho.");
        }

        s.cart.push({
            id: Number(data.product.id),
            name: data.product.name,
            price: Number(data.product.priceCents),
            reservationToken: data.reservationToken,
            expiresAt: Number(data.expiresAt)
        });

        // Retira o produto da vitrine pública.
        s.products = s.products.filter(
            item => item.id !== product.id
        );

        renderProducts();
        renderCart();

        $("message").textContent =
            `${product.name} reservado por ${RESERVATION_MINUTES} minutos.`;

    } catch (error) {
        $("message").textContent = error.message;

        try {
            await loadStore();
        } catch (refreshError) {
            console.error(refreshError);
        }

    } finally {
        button.disabled = false;
        button.textContent = "Adicionar";
    }
}

// ============================================================
// 6. LIBERAR RESERVA NO SERVIDOR
// ============================================================

async function releaseReservation(item) {
    if (!s.slug || !item.reservationToken) return;

    try {
        await api(
            `/api/store/${encodeURIComponent(s.slug)}/reservations/release`,
            jsonOptions({
                productId: item.id,
                reservationToken: item.reservationToken
            })
        );

    } catch (error) {
        console.warn("Não foi possível liberar a reserva:", error.message);
    }
}

// ============================================================
// 7. REMOVER PRODUTO DO CARRINHO
// ============================================================

async function removeFromCart(item) {
    s.cart = s.cart.filter(
        product => product.id !== item.id
    );

    renderCart();

    await releaseReservation(item);

    try {
        await loadStore();
    } catch (error) {
        console.error(error);
    }
}

// ============================================================
// 8. CONTAGEM REGRESSIVA
// ============================================================

function formatRemaining(milliseconds) {
    const seconds = Math.max(
        0,
        Math.floor(milliseconds / 1000)
    );

    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;

    return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}

async function checkExpiredReservations() {
    const now = Date.now();

    const expired = s.cart.filter(
        item => item.expiresAt <= now
    );

    if (!expired.length) {
        renderCart();
        return;
    }

    for (const item of expired) {
        s.cart = s.cart.filter(
            product => product.id !== item.id
        );

        await releaseReservation(item);
    }

    renderCart();

    $("message").textContent =
        "Uma ou mais reservas expiraram. Os produtos foram retirados do carrinho.";

    try {
        await loadStore();
    } catch (error) {
        console.error(error);
    }
}

// Atualiza a contagem a cada segundo.
setInterval(() => {
    checkExpiredReservations();
}, 1000);

// ============================================================
// 9. MOSTRAR CARRINHO
// ============================================================
/*
function renderCart() {
    const container = $("cart");

    container.replaceChildren();

    if (!s.cart.length) {
        container.textContent = "Carrinho vazio.";
    }

    s.cart.forEach(item => {
        const row = document.createElement("div");
        row.className = "cart-item";

        const name = document.createElement("strong");
        name.textContent = item.name;

        const price = document.createElement("span");
        price.textContent = brl(item.price);

        const timer = document.createElement("span");
        timer.className = "reservation-timer";

        timer.textContent =
            "Tempo restante: " +
            formatRemaining(item.expiresAt - Date.now());

        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Remover";

        remove.onclick = () => removeFromCart(item);

        row.append(
            name,
            price,
            timer,
            remove
        );

        container.append(row);
    });

    const total = s.cart.reduce(
        (sum, item) => sum + item.price,
        0
    );

    $("total").textContent = brl(total);

    const checkoutButton = $("checkout").querySelector(
        'button[type="submit"], button:not([type])'
    );

    if (checkoutButton) {
        checkoutButton.disabled =
            s.cart.length === 0 || s.checkingOut;
    }
}
*/

function renderCart() {
    const container = $("cart");
    const totalElement = $("total");

    if (!container || !totalElement) return;

    container.replaceChildren();

    if (!s.cart.length) {
        container.textContent = "Carrinho vazio.";
    }

    s.cart.forEach(item => {
        const row = document.createElement("div");
        row.className = "cart-item";

        const name = document.createElement("strong");
        name.textContent = item.name;

        const price = document.createElement("span");
        price.textContent = brl(Number(item.price) || 0);

        const timer = document.createElement("span");
        timer.className = "reservation-timer";
        timer.textContent =
            "Tempo restante: " +
            formatRemaining(Number(item.expiresAt) - Date.now());

        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Remover";
        remove.onclick = () => removeFromCart(item);

        row.append(name, price, timer, remove);
        container.append(row);
    });

    const total = s.cart.reduce((sum, item) => {
        return sum + (Number(item.price) || 0);
    }, 0);

    totalElement.textContent = brl(total);

    const checkoutButton = $("checkout")?.querySelector(
        'button[type="submit"], button:not([type])'
    );

    if (checkoutButton) {
        checkoutButton.disabled =
            s.cart.length === 0 || s.checkingOut;
    }
}

// ============================================================
// 10. FINALIZAR PEDIDO
// ============================================================

$("checkout").onsubmit = async event => {
    event.preventDefault();

    if (s.checkingOut) return;

    if (!s.slug || !s.cart.length) {
        $("message").textContent =
            "Abra uma loja e adicione produtos.";
        return;
    }

    // Verifica se as reservas ainda estão válidas.
    const now = Date.now();

    if (s.cart.some(item => item.expiresAt <= now)) {
        await checkExpiredReservations();

        $("message").textContent =
            "Uma reserva expirou. Confira seu carrinho.";

        return;
    }

    s.checkingOut = true;
    renderCart();

    try {
        const data = await api(
            `/api/store/${encodeURIComponent(s.slug)}/orders`,
            jsonOptions({
                customerName: $("customer").value.trim(),
                customerPhone: $("phone").value.trim(),
                paymentMethod: $("method").value,

                items: s.cart.map(item => ({
                    productId: item.id,
                    reservationToken: item.reservationToken
                }))
            })
        );

        $("message").textContent =
            `Pedido #${data.orderId} criado. ` +
            `Total: ${brl(data.totalCents)}. ` +
            data.message;

        // O pedido agora guarda as reservas.
        // Não devemos liberá-las ao limpar o carrinho.
        s.cart = [];

        renderCart();

        $("customer").value = "";
        $("phone").value = "";

        await loadStore();

    } catch (error) {
        $("message").textContent = error.message;

    } finally {
        s.checkingOut = false;
        renderCart();
    }
};

// ============================================================
// 11. INICIALIZAÇÃO
// ============================================================

renderCart();

if ($("status")) {
    $("status").textContent = "Informe o endereço da loja.";
}

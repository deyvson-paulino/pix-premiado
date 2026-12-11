"use strict";

const API_URL = "https://choice-originally-finding-horizontal.trycloudflare.com";

/*const API_URL = window.location.origin;*/

const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");

const loginTab = document.getElementById("tab-login");
const registerTab = document.getElementById("tab-register");

const message = document.getElementById("auth-message");

function showMessage(text, type = "") {
    message.textContent = text;
    message.className = "message " + type;
}

function showLogin() {
    loginForm.hidden = false;
    registerForm.hidden = true;

    loginTab.classList.add("active");
    registerTab.classList.remove("active");

    showMessage("");
}

function showRegister() {
    loginForm.hidden = true;
    registerForm.hidden = false;

    registerTab.classList.add("active");
    loginTab.classList.remove("active");

    showMessage("");
}

loginTab.addEventListener("click", showLogin);
registerTab.addEventListener("click", showRegister);

async function apiRequest(endpoint, data) {
    const response = await fetch(`${API_URL}${endpoint}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(data)
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(result.message || result.error || "Não foi possível concluir a operação.");
    }

    return result;
}

function saveSession(result) {
    const token = result.token || result.accessToken;

    if (!token) {
        throw new Error("A API não retornou um token de autenticação.");
    }

    localStorage.setItem("sellerToken", token);

    if (result.seller) {
        localStorage.setItem("sellerData", JSON.stringify(result.seller));
    } else if (result.user) {
        localStorage.setItem("sellerData", JSON.stringify(result.user));
    }

    window.location.href = "conta.html";
}

loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;

    showMessage("Verificando acesso...");

    try {
        const result = await apiRequest("/api/auth/login", {
            email,
            password
        });

        saveSession(result);
    } catch (error) {
        showMessage(error.message, "error");
    }
});

registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const name = document.getElementById("register-name").value.trim();
    const storeName = document.getElementById("register-store").value.trim();
    const email = document.getElementById("register-email").value.trim();
    const password = document.getElementById("register-password").value;

    showMessage("Criando sua conta...");

    try {
        const result = await apiRequest("/api/auth/register", {
            name,
            storeName,
            email,
            password
        });

        if (result.token || result.accessToken) {
            saveSession(result);
        } else {
            showMessage(
                "Conta criada! Agora entre usando seu e-mail e senha.",
                "success"
            );
            showLogin();
        }
    } catch (error) {
        showMessage(error.message, "error");
    }
});

if (localStorage.getItem("sellerToken")) {
    window.location.href = "conta.html";
}

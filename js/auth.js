
"use strict";

const router = require("express").Router();

const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("../db");

// ============================================================
// 1. CONFIGURAÇÕES
// ============================================================

function slugify(value) {
    return String(value)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 35) || "loja";
}

function createToken(seller) {
    if (!process.env.JWT_SECRET ||
        process.env.JWT_SECRET.length < 32) {
        throw new Error("JWT_SECRET inválido.");
    }

    return jwt.sign(
        {
            name: seller.name,
            slug: seller.slug
        },
        process.env.JWT_SECRET,
        {
            subject: String(seller.id),
            expiresIn: "8h"
        }
    );
}

function generateSlug(storeName) {
    const base = slugify(storeName);

    let slug = base;
    let number = 2;

    const check = db.prepare(`
        SELECT id
        FROM sellers
        WHERE slug = ?
    `);

    while (check.get(slug)) {
        slug = `${base}-${number++}`;
    }

    return slug;
}

// ============================================================
// 2. CADASTRO DO REVENDEDOR
// ============================================================

router.post("/register", async (req, res) => {
    try {
        const {
            name,
            email,
            password,
            storeName
        } = req.body || {};

        // ----------------------------------------------------
        // Validação
        // ----------------------------------------------------

        const sellerName = String(name || "").trim();
        const sellerEmail = String(email || "").trim().toLowerCase();
        const sellerPassword = String(password || "");
        const sellerStore = String(storeName || "").trim();

        if (
            !sellerName ||
            !sellerEmail ||
            !sellerPassword ||
            !sellerStore
        ) {
            return res.status(400).json({
                error: "Preencha todos os campos."
            });
        }

        if (
            sellerName.length > 100 ||
            sellerEmail.length > 150 ||
            sellerStore.length > 100
        ) {
            return res.status(400).json({
                error: "Um ou mais campos ultrapassam o limite permitido."
            });
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sellerEmail)) {
            return res.status(400).json({
                error: "Informe um e-mail válido."
            });
        }

        if (sellerPassword.length < 10) {
            return res.status(400).json({
                error: "A senha deve ter pelo menos 10 caracteres."
            });
        }

        if (sellerPassword.length > 72) {
            return res.status(400).json({
                error: "A senha ultrapassa o limite permitido."
            });
        }

        // ----------------------------------------------------
        // Verifica JWT
        // ----------------------------------------------------

        if (
            !process.env.JWT_SECRET ||
            process.env.JWT_SECRET.length < 32
        ) {
            console.error("JWT_SECRET não configurado.");

            return res.status(500).json({
                error: "Configuração de segurança do servidor inválida."
            });
        }

        // ----------------------------------------------------
        // Gera senha criptografada
        // ----------------------------------------------------

        const passwordHash = await bcrypt.hash(
            sellerPassword,
            12
        );

        // ----------------------------------------------------
        // Cria revendedor e catálogo em uma transação
        // ----------------------------------------------------

        const createSellerTransaction = db.transaction(() => {

            const slug = generateSlug(sellerStore);

            const result = db.prepare(`
                INSERT INTO sellers (
                    name,
                    email,
                    password_hash,
                    slug
                )
                VALUES (?, ?, ?, ?)
            `).run(
                sellerName,
                sellerEmail,
                passwordHash,
                slug
            );

            const sellerId = Number(result.lastInsertRowid);

            // Cria automaticamente os produtos 001 a 100.
            db.ensureSellerCatalog(sellerId);

            const seller = db.prepare(`
                SELECT
                    id,
                    name,
                    email,
                    slug,
                    created_at
                FROM sellers
                WHERE id = ?
            `).get(sellerId);

            return seller;
        });

        const seller = createSellerTransaction();

        // ----------------------------------------------------
        // Gera token
        // ----------------------------------------------------

        const token = createToken(seller);

        return res.status(201).json({
            message: "Revendedor cadastrado com sucesso.",
            seller,
            token,
            catalog: {
                totalProducts: 100,
                firstProduct: "001",
                lastProduct: "100"
            }
        });

    } catch (error) {

        if (
            error.code === "SQLITE_CONSTRAINT_UNIQUE" ||
            String(error.message).includes("UNIQUE constraint")
        ) {
            return res.status(409).json({
                error: "E-mail ou endereço da loja já cadastrado."
            });
        }

        console.error("Erro no cadastro:", error);

        return res.status(500).json({
            error: "Não foi possível cadastrar o revendedor."
        });
    }
});

// ============================================================
// 3. LOGIN DO REVENDEDOR
// ============================================================

router.post("/login", async (req, res) => {
    try {
        const {
            email,
            password
        } = req.body || {};

        const sellerEmail = String(email || "")
            .trim()
            .toLowerCase();

        const sellerPassword = String(password || "");

        if (!sellerEmail || !sellerPassword) {
            return res.status(400).json({
                error: "Informe e-mail e senha."
            });
        }

        const sellerRecord = db.prepare(`
            SELECT *
            FROM sellers
            WHERE email = ?
        `).get(sellerEmail);

        if (
            !sellerRecord ||
            !(await bcrypt.compare(
                sellerPassword,
                sellerRecord.password_hash
            ))
        ) {
            return res.status(401).json({
                error: "E-mail ou senha inválidos."
            });
        }

        // Garante que o catálogo exista também
        // para revendedores cadastrados anteriormente.

        db.ensureSellerCatalog(sellerRecord.id);

        const seller = {
            id: sellerRecord.id,
            name: sellerRecord.name,
            email: sellerRecord.email,
            slug: sellerRecord.slug
        };

        const token = createToken(seller);

        return res.json({
            message: "Login realizado com sucesso.",
            seller,
            token
        });

    } catch (error) {

        console.error("Erro no login:", error);

        return res.status(500).json({
            error: "Não foi possível realizar o login."
        });
    }
});

module.exports = router;


"use strict";

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const db = require("../db");
const adminAuth = require("../middleware/adminAuth");

const router = express.Router();

const ADMIN_SECRET = process.env.ADMIN_JWT_SECRET;

function validId(value) {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function audit(data) {
    return db.recordAdminAudit({
        actorId: data.actorId,
        action: data.action,
        entityType: data.entityType,
        entityId: data.entityId ?? null,
        cycleId: data.cycleId ?? null,
        sellerId: data.sellerId ?? null,
        details: data.details || {}
    });
}

function handleError(res, error) {
    const messages = {
        CICLO_NAO_ENCONTRADO: "Ciclo não encontrado.",
        CICLO_NAO_ENCONTRADO_OU_ENCERRADO:
            "Ciclo não encontrado ou já encerrado.",
        CICLO_NAO_ENCONTRADO_OU_NAO_ENCERRADO:
            "Ciclo não encontrado ou não está encerrado.",
        CICLO_PRECISA_SER_ENCERRADO_E_IMPRESSO:
            "O ciclo precisa estar encerrado e com relatório impresso.",
        PRODUTOS_NAO_VENDIDOS:
            "O ciclo só pode ser encerrado após a venda dos 100 produtos.",
        JA_EXISTE_CICLO_ATIVO:
            "Já existe um ciclo ativo para este vendedor."
    };

    const message = messages[error.message];

    if (message) {
        return res.status(400).json({ error: message });
    }

    console.error("Erro administrativo:", error);

    return res.status(500).json({
        error: "Não foi possível concluir a operação."
    });
}

// ============================================================
// 1. LOGIN ADMINISTRATIVO
// ============================================================

router.post("/login", async (req, res) => {
    try {
        if (!ADMIN_SECRET || ADMIN_SECRET.length < 32) {
            return res.status(500).json({
                error: "Autenticação administrativa não configurada."
            });
        }

        const email = String(req.body.email || "")
            .trim()
            .toLowerCase();

        const password = String(req.body.password || "");

        if (!email || !password) {
            return res.status(400).json({
                error: "Informe e-mail e senha."
            });
        }

        const admin = db.prepare(`
            SELECT id, name, email, password_hash, active
            FROM admins
            WHERE email = ?
        `).get(email);

        if (
            !admin ||
            admin.active !== 1 ||
            !(await bcrypt.compare(password, admin.password_hash))
        ) {
            return res.status(401).json({
                error: "E-mail ou senha inválidos."
            });
        }

        const token = jwt.sign(
            {
                type: "admin",
                name: admin.name
            },
            ADMIN_SECRET,
            {
                algorithm: "HS256",
                subject: String(admin.id),
                issuer: "pix-plataforma-admin",
                audience: "pix-plataforma-admin-panel",
                expiresIn: "4h"
            }
        );

        audit({
            actorId: admin.id,
            action: "admin_login",
            entityType: "admin",
            entityId: admin.id
        });

        return res.json({
            message: "Login administrativo realizado.",
            token,
            admin: {
                id: admin.id,
                name: admin.name,
                email: admin.email
            }
        });

    } catch (error) {
        console.error("Erro no login administrativo:", error);

        return res.status(500).json({
            error: "Não foi possível realizar o login."
        });
    }
});

// Todas as rotas seguintes exigem administrador autenticado.
router.use(adminAuth);

// ============================================================
// 2. ADMINISTRADOR AUTENTICADO
// ============================================================

router.get("/me", (req, res) => {
    res.json({
        admin: req.admin
    });
});

// ============================================================
// 3. DASHBOARD
// ============================================================

// ============================================================
// 3. DASHBOARD
// ============================================================

router.get("/dashboard", (req, res) => {
    try {
        // Total de vendedores
        const sellers = db.prepare(`
            SELECT COUNT(*) AS total
            FROM sellers
        `).get();

        // Total de produtos
        const products = db.prepare(`
            SELECT COUNT(*) AS total
            FROM products
        `).get();

        // Indicadores gerais dos pedidos
        const orders = db.prepare(`
            SELECT
                COUNT(*) AS total,

                SUM(
                    CASE WHEN payment_status = 'paid'
                    THEN 1 ELSE 0 END
                ) AS paid,

                SUM(
                    CASE WHEN payment_status = 'pending'
                    THEN 1 ELSE 0 END
                ) AS pending,

                SUM(
                    CASE WHEN payment_status = 'cancelled'
                    THEN 1 ELSE 0 END
                ) AS cancelled,

                COALESCE(SUM(
                    CASE WHEN payment_status = 'paid'
                    THEN total_cents ELSE 0 END
                ), 0) AS gross_cents,

                COALESCE(SUM(
                    CASE WHEN payment_status = 'pending'
                    THEN total_cents ELSE 0 END
                ), 0) AS pending_cents

            FROM orders
        `).get();

        // Ciclos existentes
        const allCycles = db.prepare(`
            SELECT id, status
            FROM sales_cycles
            ORDER BY id DESC
        `).all();

        // Comissão e líquido calculados conforme
        // as regras congeladas de cada ciclo
        let commissionCents = 0;
        let netCents = 0;

        for (const cycle of allCycles) {
            const summary = db.getCycleSummary(cycle.id);

            commissionCents +=
                Number(summary.totals.commissionCents || 0);

            netCents +=
                Number(summary.totals.netCents || 0);
        }

        const activeCycleCount = allCycles.filter(
            cycle => cycle.status === "active"
        ).length;

        const closedCycles = allCycles.filter(
            cycle => cycle.status === "closed"
        ).length;

        return res.json({
            sellers: Number(sellers.total || 0),

            products: Number(products.total || 0),

            orders: {
                total: Number(orders.total || 0),
                paid: Number(orders.paid || 0),
                pending: Number(orders.pending || 0),
                cancelled: Number(orders.cancelled || 0)
            },

            financial: {
                grossCents: Number(orders.gross_cents || 0),
                pendingCents: Number(orders.pending_cents || 0),
                commissionCents,
                netCents
            },

            cycles: {
                active: activeCycleCount,
                closed: closedCycles
            }
        });

    } catch (error) {
        return handleError(res, error);
    }
});



// ============================================================
// 4. VENDEDORES
// ============================================================

router.get("/sellers", (req, res) => {
    try {
        const sellers = db.prepare(`
            SELECT
                s.id,
                s.name,
                s.email,
                s.slug,
                s.created_at,

                (
                    SELECT COUNT(*)
                    FROM products p
                    WHERE p.seller_id = s.id
                ) AS total_products,

                (
                    SELECT COUNT(*)
                    FROM orders o
                    WHERE o.seller_id = s.id
                ) AS total_orders,

                (
                    SELECT COUNT(*)
                    FROM sales_cycles c
                    WHERE c.seller_id = s.id
                      AND c.status = 'active'
                ) AS active_cycles

            FROM sellers s
            ORDER BY s.id DESC
        `).all();

        return res.json({ sellers });

    } catch (error) {
        return handleError(res, error);
    }
});

// ============================================================
// 5. PRODUTOS DE UM VENDEDOR
// ============================================================

router.get("/sellers/:sellerId/products", (req, res) => {
    try {
        const sellerId = validId(req.params.sellerId);

        if (!sellerId) {
            return res.status(400).json({
                error: "ID do vendedor inválido."
            });
        }

        const seller = db.prepare(`
            SELECT id, name, email, slug
            FROM sellers
            WHERE id = ?
        `).get(sellerId);

        if (!seller) {
            return res.status(404).json({
                error: "Vendedor não encontrado."
            });
        }

        const products = db.prepare(`
            SELECT *
            FROM products
            WHERE seller_id = ?
            ORDER BY product_number ASC
        `).all(sellerId);

        return res.json({
            seller,
            products
        });

    } catch (error) {
        return handleError(res, error);
    }
});

// ============================================================
// 6. EDITAR PRODUTO
// ============================================================

router.patch("/products/:productId", (req, res) => {
    try {
        const productId = validId(req.params.productId);

        if (!productId) {
            return res.status(400).json({
                error: "ID do produto inválido."
            });
        }

        const product = db.prepare(`
            SELECT *
            FROM products
            WHERE id = ?
        `).get(productId);

        if (!product) {
            return res.status(404).json({
                error: "Produto não encontrado."
            });
        }

        const body = req.body || {};

        const name = body.name === undefined
            ? product.name
            : String(body.name).trim();

        const description = body.description === undefined
            ? product.description
            : String(body.description);

        const imageUrl = body.imageUrl === undefined
            ? product.image_url
            : String(body.imageUrl).trim();

        const priceCents = body.priceCents === undefined
            ? product.price_cents
            : Number(body.priceCents);

        const active = body.active === undefined
            ? product.active
            : body.active;

        if (
            !name ||
            name.length > 150 ||
            description.length > 2000 ||
            imageUrl.length > 2000
        ) {
            return res.status(400).json({
                error: "Nome, descrição ou imagem inválidos."
            });
        }

        if (
            !Number.isSafeInteger(priceCents) ||
            priceCents < 0 ||
            priceCents > 100000000000
        ) {
            return res.status(400).json({
                error: "Preço inválido."
            });
        }

        if (active !== 0 && active !== 1 &&
            active !== true && active !== false) {
            return res.status(400).json({
                error: "Status de ativação inválido."
            });
        }

        const activeValue = active ? 1 : 0;

        db.prepare(`
            UPDATE products
            SET
                name = ?,
                description = ?,
                image_url = ?,
                price_cents = ?,
                active = ?
            WHERE id = ?
        `).run(
            name,
            description,
            imageUrl,
            priceCents,
            activeValue,
            productId
        );

        audit({
            actorId: req.admin.id,
            action: "update_product",
            entityType: "product",
            entityId: productId,
            sellerId: product.seller_id,
            details: {
                before: {
                    name: product.name,
                    priceCents: product.price_cents,
                    active: product.active
                },
                after: {
                    name,
                    priceCents,
                    active: activeValue
                }
            }
        });

        const updated = db.prepare(`
            SELECT *
            FROM products
            WHERE id = ?
        `).get(productId);

        return res.json({
            message: "Produto atualizado.",
            product: updated
        });

    } catch (error) {
        return handleError(res, error);
    }
});

// ============================================================
// 7. TODOS OS PEDIDOS
// ============================================================

router.get("/orders", (req, res) => {
    try {
        const status = String(req.query.status || "").trim();

        const allowedStatuses = [
            "pending",
            "paid",
            "cancelled"
        ];

        const conditions = [];
        const params = [];

        if (status) {
            if (!allowedStatuses.includes(status)) {
                return res.status(400).json({
                    error: "Filtro de status inválido."
                });
            }

            conditions.push("o.payment_status = ?");
            params.push(status);
        }

        const sellerId = req.query.sellerId
            ? validId(req.query.sellerId)
            : null;

        if (req.query.sellerId && !sellerId) {
            return res.status(400).json({
                error: "ID do vendedor inválido."
            });
        }

        if (sellerId) {
            conditions.push("o.seller_id = ?");
            params.push(sellerId);
        }

        const where = conditions.length
            ? `WHERE ${conditions.join(" AND ")}`
            : "";

        const orders = db.prepare(`
            SELECT
                o.*,
                s.name AS seller_name,
                s.email AS seller_email,
                s.slug AS seller_slug
            FROM orders o
            JOIN sellers s ON s.id = o.seller_id
            ${where}
            ORDER BY o.id DESC
            LIMIT 500
        `).all(...params);

        const orderIds = orders.map(order => order.id);

        let items = [];

        if (orderIds.length) {
            const placeholders = orderIds.map(() => "?").join(",");

            items = db.prepare(`
                SELECT *
                FROM order_items
                WHERE order_id IN (${placeholders})
                ORDER BY order_id, id
            `).all(...orderIds);
        }

        const itemsByOrder = new Map();

        for (const item of items) {
            if (!itemsByOrder.has(item.order_id)) {
                itemsByOrder.set(item.order_id, []);
            }

            itemsByOrder.get(item.order_id).push(item);
        }

        const result = orders.map(order => ({
            ...order,
            items: itemsByOrder.get(order.id) || []
        }));

        return res.json({
            total: result.length,
            orders: result
        });

    } catch (error) {
        return handleError(res, error);
    }
});

// ============================================================
// 8. CANCELAR PEDIDO PENDENTE
// ============================================================

router.patch("/orders/:orderId/cancel", (req, res) => {
    try {
        const orderId = validId(req.params.orderId);

        if (!orderId) {
            return res.status(400).json({
                error: "ID do pedido inválido."
            });
        }

        const transaction = db.transaction(() => {
            const order = db.prepare(`
                SELECT *
                FROM orders
                WHERE id = ?
            `).get(orderId);

            if (!order) {
                throw new Error("PEDIDO_NAO_ENCONTRADO");
            }

            if (order.payment_status !== "pending") {
                throw new Error("PEDIDO_NAO_ESTA_PENDENTE");
            }

            const items = db.prepare(`
                SELECT product_id, reservation_token
                FROM order_items
                WHERE order_id = ?
            `).all(orderId);

            for (const item of items) {
                if (item.reservation_token) {
                    db.prepare(`
                        UPDATE products
                        SET
                            status = 'available',
                            reserved_by = NULL,
                            reserved_until = NULL
                        WHERE id = ?
                          AND seller_id = ?
                          AND status = 'reserved'
                          AND reserved_by = ?
                    `).run(
                        item.product_id,
                        order.seller_id,
                        item.reservation_token
                    );
                }
            }

            db.prepare(`
                UPDATE orders
                SET
                    payment_status = 'cancelled',
                    admin_cancelled_at = CURRENT_TIMESTAMP,
                    admin_cancelled_by = ?
                WHERE id = ?
            `).run(req.admin.id, orderId);

            audit({
                actorId: req.admin.id,
                action: "cancel_order",
                entityType: "order",
                entityId: orderId,
                cycleId: order.cycle_id,
                sellerId: order.seller_id,
                details: {
                    previousStatus: "pending",
                    newStatus: "cancelled"
                }
            });

            return true;
        });

        transaction.immediate();

        return res.json({
            message: "Pedido cancelado."
        });

    } catch (error) {
        if (error.message === "PEDIDO_NAO_ENCONTRADO") {
            return res.status(404).json({
                error: "Pedido não encontrado."
            });
        }

        if (error.message === "PEDIDO_NAO_ESTA_PENDENTE") {
            return res.status(400).json({
                error: "Somente pedidos pendentes podem ser cancelados por esta operação."
            });
        }

        return handleError(res, error);
    }
});

// ============================================================
// 9. OCULTAR PEDIDO DA ÁREA DO VENDEDOR
// ============================================================

router.patch("/orders/:orderId/hide", (req, res) => {
    try {
        const orderId = validId(req.params.orderId);

        if (!orderId) {
            return res.status(400).json({
                error: "ID do pedido inválido."
            });
        }

        const order = db.prepare(`
            SELECT *
            FROM orders
            WHERE id = ?
        `).get(orderId);

        if (!order) {
            return res.status(404).json({
                error: "Pedido não encontrado."
            });
        }

        db.prepare(`
            UPDATE orders
            SET admin_hidden = 1
            WHERE id = ?
        `).run(orderId);

        audit({
            actorId: req.admin.id,
            action: "hide_order",
            entityType: "order",
            entityId: orderId,
            cycleId: order.cycle_id,
            sellerId: order.seller_id
        });

        return res.json({
            message: "Pedido ocultado da área do vendedor."
        });

    } catch (error) {
        return handleError(res, error);
    }
});

// ============================================================
// 10. CICLOS DE VENDAS
// ============================================================

router.get("/cycles", (req, res) => {
    try {
        const cycles = db.prepare(`
            SELECT
                c.*,
                s.name AS seller_name,
                s.email AS seller_email,
                s.slug AS seller_slug
            FROM sales_cycles c
            JOIN sellers s ON s.id = c.seller_id
            ORDER BY c.id DESC
        `).all();

        const result = cycles.map(cycle => ({
            ...cycle,
            summary: db.getCycleSummary(cycle.id).totals
        }));

        return res.json({ cycles: result });

    } catch (error) {
        return handleError(res, error);
    }
});

// ============================================================
// 11. DETALHES FINANCEIROS DE UM CICLO
// ============================================================

router.get("/cycles/:cycleId", (req, res) => {
    try {
        const cycleId = validId(req.params.cycleId);

        if (!cycleId) {
            return res.status(400).json({
                error: "ID do ciclo inválido."
            });
        }

        const summary = db.getCycleSummary(cycleId);

        const orders = db.prepare(`
            SELECT *
            FROM orders
            WHERE cycle_id = ?
            ORDER BY id DESC
        `).all(cycleId);

        return res.json({
            ...summary,
            orders
        });

    } catch (error) {
        if (error.message === "CICLO_NAO_ENCONTRADO") {
            return res.status(404).json({
                error: "Ciclo não encontrado."
            });
        }

        return handleError(res, error);
    }
});

// ============================================================
// 12. ENCERRAR CICLO
// ============================================================

router.post("/cycles/:cycleId/close", (req, res) => {
    try {
        const cycleId = validId(req.params.cycleId);

        if (!cycleId) {
            return res.status(400).json({
                error: "ID do ciclo inválido."
            });
        }

        const result = db.closeSalesCycle(
            cycleId,
            req.admin.id
        );

        return res.json({
            message: "Ciclo encerrado.",
            result
        });

    } catch (error) {
        return handleError(res, error);
    }
});

// ============================================================
// 13. REGISTRAR IMPRESSÃO DO RELATÓRIO
// ============================================================

router.post("/cycles/:cycleId/printed", (req, res) => {
    try {
        const cycleId = validId(req.params.cycleId);

        if (!cycleId) {
            return res.status(400).json({
                error: "ID do ciclo inválido."
            });
        }

        const result = db.markCycleReportPrinted(
            cycleId,
            req.admin.id
        );

        return res.json({
            message: "Impressão do relatório registrada.",
            cycle: result
        });

    } catch (error) {
        return handleError(res, error);
    }
});

// ============================================================
// 14. EXCLUIR CICLO E INICIAR NOVO
// ============================================================

router.delete("/cycles/:cycleId", (req, res) => {
    try {
        const cycleId = validId(req.params.cycleId);

        if (!cycleId) {
            return res.status(400).json({
                error: "ID do ciclo inválido."
            });
        }

        const confirmation = String(req.body.confirmation || "");

        if (confirmation !== `EXCLUIR-CICLO-${cycleId}`) {
            return res.status(400).json({
                error: `Confirmação necessária: EXCLUIR-CICLO-${cycleId}`
            });
        }

        const result = db.deleteCycleAndStartNext(
            cycleId,
            req.admin.id
        );

        return res.json({
            message: "Ciclo excluído e novo ciclo iniciado.",
            result
        });

    } catch (error) {
        return handleError(res, error);
    }
});

// ============================================================
// 15. CONFIGURAÇÕES DE COMISSÃO
// ============================================================

router.get("/commission", (req, res) => {
    return res.json({
        commission: db.getCommissionSettings()
    });
});

router.patch("/commission", (req, res) => {
    try {
        const body = req.body || {};

        const commission = db.updateCommissionSettings({
            thresholdCents: Number(body.thresholdCents),
            belowBps: Number(body.belowBps),
            aboveBps: Number(body.aboveBps)
        });

        audit({
            actorId: req.admin.id,
            action: "update_commission_settings",
            entityType: "platform_settings",
            entityId: 1,
            details: commission
        });

        return res.json({
            message: "Configurações de comissão atualizadas.",
            commission
        });

    } catch (error) {
        if (
            error.message === "CONFIGURACAO_COMISSAO_INVALIDA" ||
            error.message === "LIMITE_COMISSAO_INVALIDO" ||
            error.message === "COMISSAO_INVALIDA"
        ) {
            return res.status(400).json({
                error: "Os valores de comissão são inválidos."
            });
        }

        return handleError(res, error);
    }
});

// ============================================================
// 16. AUDITORIA
// ============================================================

router.get("/audit", (req, res) => {
    try {
        const limitValue = Number(req.query.limit || 100);

        const limit = Number.isSafeInteger(limitValue)
            ? Math.min(Math.max(limitValue, 1), 500)
            : 100;

        const records = db.prepare(`
            SELECT
                a.*,
                ad.name AS admin_name,
                s.name AS seller_name
            FROM admin_audit a
            LEFT JOIN admins ad ON ad.id = a.actor_id
            LEFT JOIN sellers s ON s.id = a.seller_id
            ORDER BY a.id DESC
            LIMIT ?
        `).all(limit);

        return res.json({
            total: records.length,
            records
        });

    } catch (error) {
        return handleError(res, error);
    }
});

module.exports = router;

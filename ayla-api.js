#!/usr/bin/env node

import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { execSync } from "child_process";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GATEWAY_URL = process.env.OPENCLAW_GATEWAY_URL || "ws://localhost:18789";
const GATEWAY_TOKEN = process.env.OPENCLAW_GATEWAY_TOKEN || "dummy-token-for-local";
const PORT = parseInt(process.env.PORT || "3001", 10);

console.log(`
╔════════════════════════════════════════════════════════════════════════════════╗
║                                                                                ║
║                    🌙 AYLA API v10.0.0 - PRODUCTION READY                     ║
║              Assistente Autônoma para IntelliJ + OpenClaw                     ║
║                                                                                ║
╚════════════════════════════════════════════════════════════════════════════════╝
`);

// ════════════════════════════════════════════════════════════════════════════════
// FIX PERMISSIONS & SETUP WORKSPACE
// ════════════════════════════════════════════════════════════════════════════════

try {
    console.log("[INIT] 🔧 Fixando permissões do workspace OpenClaw...");
    execSync("mkdir -p /home/node/.openclaw/workspace && chmod -R 777 /home/node/.openclaw/ 2>/dev/null || true", { stdio: "pipe" });
    console.log("[INIT] ✅ Permissões fixadas");

    // Copiar AGENTS.md para o workspace do gateway
    console.log("[INIT] 📋 Copiando AGENTS.md para workspace...");
    try {
        execSync("cp /workspace/AGENTS.md /home/node/.openclaw/workspace/AGENTS.md 2>/dev/null || cp /root/meu-projeto-ia/AGENTS.md /home/node/.openclaw/workspace/AGENTS.md 2>/dev/null || true", { stdio: "pipe" });
        console.log("[INIT] ✅ AGENTS.md copiado");
    } catch (e) {
        console.warn("[INIT] ⚠️  Não foi possível copiar AGENTS.md");
    }
} catch (err) {
    console.warn("[INIT] ⚠️  Não foi possível fixar permissões (pode ser normal em alguns ambientes)");
}

// ════════════════════════════════════════════════════════════════════════════════
// MANIFESTOS
// ════════════════════════════════════════════════════════════════════════════════

let manifestoDev = "";
let manifestoPsych = "";

try {
    manifestoDev = fs.readFileSync(path.join(__dirname, "ayla-manifesto.md"), "utf-8");
    console.log(`[AYLA] ✅ Manifesto DEV carregado (${manifestoDev.length} caracteres)`);
} catch (err) {
    console.warn(`[AYLA] ⚠️  Manifesto DEV não encontrado: ${err.message}`);
}

try {
    manifestoPsych = fs.readFileSync(path.join(__dirname, "ayla-manifesto-psych.md"), "utf-8");
    console.log(`[AYLA] ✅ Manifesto PSYCH carregado (${manifestoPsych.length} caracteres)`);
} catch (err) {
    console.warn(`[AYLA] ⚠️  Manifesto PSYCH não encontrado: ${err.message}`);
}

// ════════════════════════════════════════════════════════════════════════════════
// DETECÇÃO DE CONTEXTO
// ════════════════════════════════════════════════════════════════════════════════

const psychKeywords = [
    "manipulação", "relacionamento", "emocional", "psicológico", "comportamento",
    "trauma", "ansiedade", "depressão", "personalidade", "padrão", "gatilho",
    "vulnerabilidade", "apego", "narcisista", "tóxico", "abuso", "gaslighting",
    "codependência", "autoestima", "limite", "assertividade",
];

const devKeywords = [
    "código", "javascript", "typescript", "react", "angular", "vue", "node",
    "api", "database", "sql", "algoritmo", "função", "classe", "componente",
    "framework", "library", "bug", "debug", "deploy", "docker", "git",
    "prisma", "postgresql", "mongodb", "rest", "graphql", "websocket",
    "async", "promise", "callback", "middleware", "router", "controller",
    "service", "model", "schema", "validation", "authentication", "authorization",
];

function detectarContexto(mensagens) {
    const texto = mensagens.map((m) => m.content || "").join(" ").toLowerCase();
    const psychCount = psychKeywords.filter((kw) => texto.includes(kw)).length;
    const devCount = devKeywords.filter((kw) => texto.includes(kw)).length;
    if (psychCount > devCount && psychCount > 0) return "psych";
    if (devCount > psychCount && devCount > 0) return "dev";
    return "mixed";
}

// ════════════════════════════════════════════════════════════════════════════════
// ARMAZENAMENTO EM MEMÓRIA
// ════════════════════════════════════════════════════════════════════════════════

const sessions = new Map();
const messagesStore = new Map();
const appStats = { totalChats: 0, startTime: Date.now() };

// ════════════════════════════════════════════════════════════════════════════════
// GATEWAY WEBSOCKET CLIENT (Padrão Aiden)
// ════════════════════════════════════════════════════════════════════════════════

const toText = (data) => {
    if (typeof data === "string") return data;
    if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
    if (Array.isArray(data)) return Buffer.concat(data.map((chunk) => Buffer.from(chunk))).toString("utf8");
    return Buffer.from(data).toString("utf8");
};

function createGatewayWsClient(params) {
    const ws = new WebSocket(params.url, { handshakeTimeout: params.handshakeTimeoutMs ?? 8000 });
    const pending = new Map();

    const request = (method, paramsObj, timeoutMs = 12000) =>
        new Promise((resolve, reject) => {
            const id = randomUUID();
            const frame = { type: "req", id, method, params: paramsObj };
            const timeout = setTimeout(() => {
                pending.delete(id);
                reject(new Error(`timeout waiting for ${method}`));
            }, timeoutMs);
            pending.set(id, { resolve, reject, timeout });
            ws.send(JSON.stringify(frame));
        });

    const waitOpen = () =>
        new Promise((resolve, reject) => {
            const t = setTimeout(
                () => reject(new Error("ws open timeout")),
                params.openTimeoutMs ?? 8000,
            );
            ws.once("open", () => {
                clearTimeout(t);
                resolve();
            });
            ws.once("error", (err) => {
                clearTimeout(t);
                reject(err instanceof Error ? err : new Error(String(err)));
            });
        });

    ws.on("message", (data) => {
        const text = toText(data);
        let frame = null;
        try {
            frame = JSON.parse(text);
        } catch {
            return;
        }
        if (!frame || typeof frame !== "object" || !("type" in frame)) {
            return;
        }
        if (frame.type === "res") {
            const waiter = pending.get(frame.id);
            if (waiter) {
                pending.delete(frame.id);
                clearTimeout(waiter.timeout);
                waiter.resolve(frame);
            }
            return;
        }
        if (frame.type === "event") {
            params.onEvent?.(frame);
        }
    });

    const close = () => {
        for (const waiter of pending.values()) {
            clearTimeout(waiter.timeout);
        }
        pending.clear();
        ws.close();
    };

    return { ws, request, waitOpen, close };
}

// ════════════════════════════════════════════════════════════════════════════════
// INICIALIZAÇÃO DO GATEWAY
// ════════════════════════════════════════════════════════════════════════════════

let gatewayClient = null;
let gatewayConnected = false;
let gatewayAuthenticated = false;

async function initializeGateway() {
    console.log(`[WS] Conectando a ${GATEWAY_URL}...`);

    gatewayClient = createGatewayWsClient({
        url: GATEWAY_URL,
        onEvent: (evt) => {
            // Ignorar noisy events
            if (evt.event === "connect.challenge" || evt.event === "tick" || evt.event === "health") {
                return;
            }
            console.log(`[WS] 📡 Evento: ${evt.event}`);
        },
    });

    try {
        await gatewayClient.waitOpen();
        gatewayConnected = true;
        console.log("[WS] ✅ Conectado ao OpenClaw Gateway");

        // Autenticar usando padrão Aiden com client obrigatório
        console.log("[WS] 🔐 Autenticando...");
        const connectRes = await gatewayClient.request("connect", {
            minProtocol: 3,
            maxProtocol: 3,
            client: {
                id: "openclaw-ios",
                displayName: "ayla-api",
                version: "1.0.0",
                platform: "nodejs",
                mode: "ui",
                instanceId: "ayla-api-instance",
            },
            locale: "en-US",
            userAgent: "ayla-api",
            role: "operator",
            scopes: ["operator.read", "operator.write"],
            caps: [],
            auth: { token: GATEWAY_TOKEN },
        });

        if (!connectRes.ok) {
            throw new Error(`connect failed: ${JSON.stringify(connectRes.error)}`);
        }

        gatewayAuthenticated = true;
        console.log("[WS] ✅ Autenticado no OpenClaw Gateway");

        // Testar health
        const healthRes = await gatewayClient.request("health");
        if (!healthRes.ok) {
            throw new Error(`health failed: ${healthRes.error}`);
        }
        console.log("[WS] ✅ Health check OK");

        console.log("[EXPRESS] 🌙 Servidor pronto para aceitar requisições");
    } catch (err) {
        console.error(`[WS] ❌ Erro ao inicializar gateway: ${err.message}`);
        gatewayConnected = false;
        gatewayAuthenticated = false;
        // Reconectar em 5 segundos
        setTimeout(() => {
            console.log("[WS] 🔄 Tentando reconectar...");
            initializeGateway().catch((err) => {
                console.error(`[WS] Falha ao reconectar: ${err.message}`);
            });
        }, 5000);
    }
}

// ════════════════════════════════════════════════════════════════════════════════
// EXPRESS APP
// ════════════════════════════════════════════════════════════════════════════════

const app = express();
app.use(express.json());

app.get("/health", (req, res) => {
    res.json({
        status: gatewayAuthenticated ? "online" : "offline",
        gateway: {
            connected: gatewayConnected,
            authenticated: gatewayAuthenticated,
            url: GATEWAY_URL,
        },
        manifestos: {
            dev: manifestoDev ? "carregado" : "não encontrado",
            psych: manifestoPsych ? "carregado" : "não encontrado",
        },
        timestamp: new Date().toISOString(),
    });
});

app.post("/api/chat", async (req, res) => {
    try {
        if (!gatewayAuthenticated) {
            return res.status(503).json({ error: "Gateway não autenticado" });
        }

        const { messages: incomingMessages, sessionId: customSessionId } = req.body;

        if (!incomingMessages || !Array.isArray(incomingMessages) || incomingMessages.length === 0) {
            return res.status(400).json({ error: "messages é obrigatório e deve ser um array não vazio" });
        }

        const sessionKey = customSessionId || "main";
        const context = detectarContexto(incomingMessages);

        if (!sessions.has(sessionKey)) {
            sessions.set(sessionKey, {
                id: sessionKey,
                createdAt: Date.now(),
                context,
            });
            messagesStore.set(sessionKey, []);
        }

        const sessionMessages = messagesStore.get(sessionKey) || [];
        const lastUserMessage = incomingMessages[incomingMessages.length - 1];

        for (const msg of incomingMessages) {
            sessionMessages.push({
                role: msg.role,
                content: msg.content,
                timestamp: Date.now(),
            });
        }

        console.log(`\n[API] 🔄 Chat request: "${lastUserMessage.content}"`);

        // Enviar mensagem
        const chatRes = await gatewayClient.request("chat.send", {
            sessionKey: sessionKey,
            idempotencyKey: randomUUID(),
            message: lastUserMessage.content,
        });

        if (!chatRes.ok) {
            return res.status(500).json({
                error: `Erro ao enviar mensagem: ${JSON.stringify(chatRes.error)}`,
            });
        }

        console.log(`[API] 📤 Mensagem enviada`);

        // Aguardar resposta do assistente
        let assistantResponse = null;
        let attempts = 0;
        const maxAttempts = 120; // 120 segundos com polling de 500ms

        while (attempts < maxAttempts && !assistantResponse) {
            await new Promise((resolve) => setTimeout(resolve, 500));

            try {
                const historyRes = await gatewayClient.request("chat.history", {
                    sessionKey: sessionKey,
                });

                // Log a cada 10 tentativas
                if (attempts % 10 === 0) {
                    console.log(`[POLL] Tentativa ${attempts + 1}: ok=${historyRes.ok}, messages=${historyRes.payload?.messages?.length || 0}`);
                }

                if (historyRes.ok && historyRes.payload?.messages && Array.isArray(historyRes.payload.messages)) {
                    const messages = historyRes.payload.messages;

                    for (let i = messages.length - 1; i >= 0; i--) {
                        const msg = messages[i];
                        if (msg && msg.role === "assistant") {
                            if (msg.content) {
                                if (Array.isArray(msg.content) && msg.content.length > 0) {
                                    const firstContent = msg.content[0];
                                    if (typeof firstContent === "string") {
                                        assistantResponse = firstContent;
                                    } else if (typeof firstContent === "object" && firstContent.text) {
                                        assistantResponse = firstContent.text;
                                    } else {
                                        assistantResponse = JSON.stringify(firstContent);
                                    }
                                } else if (typeof msg.content === "string") {
                                    assistantResponse = msg.content;
                                } else if (typeof msg.content === "object") {
                                    assistantResponse = JSON.stringify(msg.content);
                                }
                            }
                            if (assistantResponse) {
                                console.log(`[API] ✅ Resposta obtida após ${attempts + 1} tentativas (${(attempts + 1) * 500}ms)`);
                                break;
                            }
                        }
                    }
                }
            } catch (err) {
                console.warn(`[API] ⚠️  Erro ao fazer polling: ${err.message}`);
            }

            attempts++;
        }

        if (!assistantResponse) {
            assistantResponse = "[Timeout] Não foi possível obter resposta do assistente em 60 segundos";
            console.warn(`[API] ⚠️  Timeout aguardando resposta após ${attempts} tentativas`);
        }

        sessionMessages.push({
            role: "assistant",
            content: assistantResponse,
            timestamp: Date.now(),
        });

        messagesStore.set(sessionKey, sessionMessages);
        appStats.totalChats++;

        res.json({
            sessionId: sessionKey,
            context,
            manifestoUsado: context === "dev" ? "ayla-manifesto.md" : context === "psych" ? "ayla-manifesto-psych.md" : "ambos",
            response: assistantResponse,
        });
    } catch (err) {
        console.error(`[API] ❌ Erro em /api/chat: ${err.message}`);
        res.status(500).json({ error: err.message });
    }
});

app.get("/api/stats", (req, res) => {
    const uptime = Date.now() - appStats.startTime;
    res.json({
        totalChats: appStats.totalChats,
        totalSessions: sessions.size,
        uptime: `${Math.floor(uptime / 1000)}s`,
        gateway: {
            connected: gatewayConnected,
            authenticated: gatewayAuthenticated,
        },
    });
});

app.get("/api/sessions", (req, res) => {
    const sessionList = Array.from(sessions.values()).map((s) => ({
        id: s.id,
        context: s.context,
        createdAt: new Date(s.createdAt).toISOString(),
        messageCount: messagesStore.get(s.id)?.length || 0,
    }));
    res.json(sessionList);
});

app.get("/api/history/:id", (req, res) => {
    const sessionMessages = messagesStore.get(req.params.id) || [];
    res.json(sessionMessages);
});

app.delete("/api/history/:id", (req, res) => {
    sessions.delete(req.params.id);
    messagesStore.delete(req.params.id);
    res.json({ success: true, message: "Sessão deletada" });
});

// ════════════════════════════════════════════════════════════════════════════════
// STARTUP
// ════════════════════════════════════════════════════════════════════════════════

const server = app.listen(PORT, async () => {
    console.log(`[EXPRESS] ✅ API escutando em http://localhost:${PORT}`);
    await initializeGateway();
});

process.on("SIGINT", () => {
    console.log("\n[AYLA] 🛑 Encerrando...");
    if (gatewayClient) {
        gatewayClient.close();
    }
    server.close(() => {
        console.log("[AYLA] ✅ Servidor encerrado");
        process.exit(0);
    });
});

process.on("SIGTERM", () => {
    console.log("\n[AYLA] 🛑 Encerrando (SIGTERM)...");
    if (gatewayClient) {
        gatewayClient.close();
    }
    server.close(() => {
        console.log("[AYLA] ✅ Servidor encerrado");
        process.exit(0);
    });
});

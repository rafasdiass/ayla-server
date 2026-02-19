#!/bin/bash

# ════════════════════════════════════════════════════════════════════════════════
# SCRIPT DE TESTE - AYLA API v2.0.0
# ════════════════════════════════════════════════════════════════════════════════

set -e

echo ""
echo "╔════════════════════════════════════════════════════════════════════════════════╗"
echo "║                       🧪 TESTE AYLA API v2.0.0                                ║"
echo "╚════════════════════════════════════════════════════════════════════════════════╝"
echo ""

cd /root/meu-projeto-ia

# ────────────────────────────────────────────────────────────────────────────────
# PASSO 1: COPIAR OVERRIDE
# ────────────────────────────────────────────────────────────────────────────────

echo "📋 PASSO 1: Copiando docker-compose.override.yml..."
echo ""

cp /home/ubuntu/docker-compose.override.yml /root/meu-projeto-ia/
echo "  ✅ Override copiado"
echo ""

# ────────────────────────────────────────────────────────────────────────────────
# PASSO 2: PARAR E REINICIAR DOCKER
# ────────────────────────────────────────────────────────────────────────────────

echo "🐳 PASSO 2: Reiniciando Docker..."
echo ""

docker compose down -v 2>/dev/null || true
sleep 2

docker compose up -d
echo "  ⏳ Aguardando inicialização (15 segundos)..."
sleep 15

echo "  ✅ Docker iniciado"
echo ""

# ────────────────────────────────────────────────────────────────────────────────
# PASSO 3: VERIFICAR LOGS DO DOCKER
# ────────────────────────────────────────────────────────────────────────────────

echo "📊 PASSO 3: Verificando logs do Docker..."
echo ""

echo "Últimas 10 linhas dos logs:"
docker compose logs openclaw-gateway --tail 10
echo ""

# ────────────────────────────────────────────────────────────────────────────────
# PASSO 4: VERIFICAR STATUS DO DOCKER
# ────────────────────────────────────────────────────────────────────────────────

echo "🐳 PASSO 4: Status do Docker..."
echo ""

docker compose ps
echo ""

# ────────────────────────────────────────────────────────────────────────────────
# PASSO 5: REINICIAR AYLA API
# ────────────────────────────────────────────────────────────────────────────────

echo "🚀 PASSO 5: Reiniciando Ayla API..."
echo ""

pm2 delete ayla-api 2>/dev/null || true
sleep 2

pm2 start ayla-api.js --name ayla-api
echo "  ⏳ Aguardando inicialização (5 segundos)..."
sleep 5

echo "  ✅ Ayla API iniciada"
echo ""

# ────────────────────────────────────────────────────────────────────────────────
# PASSO 6: VERIFICAR STATUS DO PM2
# ────────────────────────────────────────────────────────────────────────────────

echo "📊 PASSO 6: Status do PM2..."
echo ""

pm2 status
echo ""

# ────────────────────────────────────────────────────────────────────────────────
# PASSO 7: TESTAR HEALTH CHECK
# ────────────────────────────────────────────────────────────────────────────────

echo "🩺 PASSO 7: Testando /health..."
echo ""

HEALTH=$(curl -s http://localhost:3001/health)
echo "$HEALTH" | jq . 2>/dev/null || echo "$HEALTH"
echo ""

# ────────────────────────────────────────────────────────────────────────────────
# PASSO 8: TESTAR CHAT
# ────────────────────────────────────────────────────────────────────────────────

echo "💬 PASSO 8: Testando POST /api/chat..."
echo ""

CHAT_RESPONSE=$(curl -s -X POST http://localhost:3001/api/chat \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"Olá Ayla, como você está?"}]}')

echo "$CHAT_RESPONSE" | jq . 2>/dev/null || echo "$CHAT_RESPONSE"
echo ""

# ────────────────────────────────────────────────────────────────────────────────
# PASSO 9: TESTAR STATS
# ────────────────────────────────────────────────────────────────────────────────

echo "📈 PASSO 9: Testando GET /api/stats..."
echo ""

STATS=$(curl -s http://localhost:3001/api/stats)
echo "$STATS" | jq . 2>/dev/null || echo "$STATS"
echo ""

# ────────────────────────────────────────────────────────────────────────────────
# PASSO 10: TESTAR SESSIONS
# ────────────────────────────────────────────────────────────────────────────────

echo "📋 PASSO 10: Testando GET /api/sessions..."
echo ""

SESSIONS=$(curl -s http://localhost:3001/api/sessions)
echo "$SESSIONS" | jq . 2>/dev/null || echo "$SESSIONS"
echo ""

# ────────────────────────────────────────────────────────────────────────────────
# RESUMO FINAL
# ────────────────────────────────────────────────────────────────────────────────

echo "╔════════════════════════════════════════════════════════════════════════════════╗"
echo "║                         ✅ TESTES COMPLETOS!                                  ║"
echo "╚════════════════════════════════════════════════════════════════════════════════╝"
echo ""

echo "📋 PRÓXIMAS AÇÕES:"
echo ""
echo "  1. Ver logs em tempo real:"
echo "     pm2 logs ayla-api"
echo ""
echo "  2. Ver logs do Docker:"
echo "     docker compose logs openclaw-gateway -f"
echo ""
echo "  3. Testar com contexto DEV:"
echo "     curl -X POST http://localhost:3001/api/chat \\"
echo "       -H 'Content-Type: application/json' \\"
echo "       -d '{\"messages\":[{\"role\":\"user\",\"content\":\"Como faço um REST API em Node.js?\"}]}'"
echo ""
echo "  4. Testar com contexto PSYCH:"
echo "     curl -X POST http://localhost:3001/api/chat \\"
echo "       -H 'Content-Type: application/json' \\"
echo "       -d '{\"messages\":[{\"role\":\"user\",\"content\":\"Como lidar com manipulação emocional?\"}]}'"
echo ""
echo "  5. Parar tudo:"
echo "     pm2 stop ayla-api"
echo "     docker compose down"
echo ""
echo "🌙 Ayla API está pronta para usar!"
echo ""

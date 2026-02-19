# 🌙 AYLA — Assistente Autônoma para IntelliJ

> **Thin Client no IntelliJ. Fat Server no OpenClaw. Zero duplicação.**

---

## 🏗️ Arquitetura

```
┌─────────────────────────────────────────────────────┐
│  IntelliJ Plugin (Thin Client)                      │
│  AylaToolWindow → AylaService → HTTP POST /api/chat │
└───────────────────────┬─────────────────────────────┘
                        │ HTTP :3001
┌───────────────────────▼─────────────────────────────┐
│  ayla-api.js  (pm2)                                  │
│  Express API + Detecção de Contexto + Manifestos     │
└───────────────────────┬─────────────────────────────┘
                        │ WebSocket :18789
┌───────────────────────▼─────────────────────────────┐
│  OpenClaw Gateway  (Docker)                          │
│  Loop ReAct + Ferramentas MCP (fs, git, bash...)     │
└───────────────────────┬─────────────────────────────┘
                        │
                       LLM
```

**Por que thin client?**  
O OpenClaw já possui todas as ferramentas (filesystem, git, bash, etc). O plugin não precisa reimplementar nada — ele apenas envia a mensagem e exibe a resposta. Toda autonomia vive no servidor.

---

## 📁 Arquivos do Servidor

```
/root/meu-projeto-ia/
├── ayla-api.js              ← API principal (gerenciada pelo pm2)
├── ayla-cli.js              ← CLI opcional (debug via terminal)
├── ayla                     ← Script bash wrapper da CLI
├── ayla-web.js              ← Interface web opcional
├── ayla-manifesto.md        ← Manifesto DEV (injetado no system prompt)
├── ayla-manifesto-psych.md  ← Manifesto PSYCH (injetado no system prompt)
├── sessions-history.json    ← Criado automaticamente (persistência)
├── package.json
└── docker-compose.yml       ← OpenClaw Gateway
```

> **O plugin IntelliJ não precisa de nenhum arquivo no servidor além da API rodando.**  
> Ele apenas faz `POST http://<IP>:3001/api/chat` com `{ messages: [...] }`.

---

## ⚡ Comandos do Servidor

### 🐳 Docker (OpenClaw)

```bash
# Subir o container OpenClaw
docker compose up -d

# Derrubar o container
docker compose down

# Ver status
docker compose ps

# Ver logs do OpenClaw
docker compose logs -f
```

### 🟢 PM2 (API Ayla)

```bash
# Iniciar a API
pm2 start ayla-api.js --name ayla-api

# Parar a API
pm2 stop ayla-api

# Reiniciar a API
pm2 restart ayla-api

# Ver status
pm2 status

# Ver logs em tempo real
pm2 logs ayla-api

# Persistir para sobreviver a reboots
pm2 save
pm2 startup
```

### 🔄 Atualizar o Servidor

```bash
# 1. Ir para o diretório
cd /root/meu-projeto-ia/

# 2. Puxar atualizações
git pull

# 3. Reinstalar dependências (se mudou package.json)
npm install

# 4. Reiniciar a API
pm2 restart ayla-api

# 5. Confirmar que está rodando
pm2 status
curl http://localhost:3001/health
```

### 🔁 Reinicialização Completa (quando tudo trava)

```bash
# 1. Derrubar tudo
pm2 stop ayla-api
docker compose down

# 2. Subir na ordem correta
docker compose up -d
sleep 3
pm2 start ayla-api.js --name ayla-api

# 3. Verificar
docker compose ps
pm2 status
curl http://localhost:3001/health
```

---

## 🔌 Plugin IntelliJ

### Como funciona

O plugin é um **thin client HTTP** puro:

```
AylaToolWindow (UI)
    └── AylaService.sendMessage(text)
            └── POST http://72.61.39.227:3001/api/chat
                    Body: { "messages": [{"role": "user", "content": "..."}] }
                    Response: { "response": "...", "context": "dev|psych|mixed" }
```

Não há lógica de ferramentas, loop ReAct, ou parsing de actions no plugin. Tudo isso é responsabilidade do OpenClaw no servidor.

### Arquivos do Plugin

| Arquivo | Responsabilidade |
|---|---|
| `AylaService.kt` | Gerencia histórico de conversa e faz o HTTP POST |
| `AylaServiceConstants.kt` | Constantes: URL da API, timeouts, mensagens |
| `AylaToolWindow.kt` | UI: campo de input, área de chat, botões |
| `AylaToolWindowFactory.kt` | Registra a janela lateral no IntelliJ |
| `AylaBundle.kt` | Internacionalização de strings |

### Configurar URL da API

A URL padrão está em `AylaServiceConstants.kt`:

```kotlin
const val API_URL = "http://72.61.39.227:3001/api/chat"
```

Para usar variável de ambiente (opcional):
```bash
# No sistema onde o IntelliJ roda
export AYLA_API_URL="http://SEU_IP:3001/api/chat"
```

---

## 🩺 Health Check

```bash
# Verificar API
curl http://localhost:3001/health

# Resposta esperada:
# {
#   "status": "online",
#   "sessions": 3,
#   "manifestos": { "dev": "carregado (X KB)", "psych": "carregado (X KB)" },
#   "websocket": { "status": "connected", ... }
# }
```

---

## 🎯 Contextos (Dual Manifesto)

A API detecta automaticamente o contexto com base nas palavras da mensagem:

| Contexto | Quando Ativa | Manifesto Injetado |
|---|---|---|
| `dev` | Palavras de código (Angular, NestJS, bug, API...) | `ayla-manifesto.md` |
| `psych` | Palavras de relacionamento (comportamento, manipulação...) | `ayla-manifesto-psych.md` |
| `mixed` | Ambos detectados | Ambos os manifestos |

O plugin também pode forçar o contexto via `forceContext` no payload — mas a detecção automática já funciona bem para uso via IntelliJ.

---

## 🛠️ CLI (Opcional — Debug via Terminal)

```bash
# Chat com detecção automática
./ayla "Crie um componente standalone no Angular"

# Forçar contexto
./ayla dev "Revise este código TypeScript"
./ayla psych "Analise este padrão de comportamento"

# Status
./ayla health
./ayla stats

# Histórico
./ayla history list
./ayla history show <sessionId>
./ayla history clear <sessionId>
./ayla history clearall
```

---

## 🔧 Resolução de Problemas

### Plugin não conecta na API
```bash
# 1. Verificar se a API está rodando
pm2 status
curl http://72.61.39.227:3001/health

# 2. Verificar firewall (porta 3001)
ufw status
ufw allow 3001

# 3. Reiniciar API
pm2 restart ayla-api
```

### API não conecta no OpenClaw
```bash
# 1. Verificar se Docker está rodando
docker compose ps

# 2. Verificar logs do OpenClaw
docker compose logs -f

# 3. Reiniciar OpenClaw
docker compose down && docker compose up -d
```

### Manifestos não carregam
```bash
# Verificar se existem
ls -la /root/meu-projeto-ia/ayla-manifesto*.md

# Verificar no health
curl http://localhost:3001/health | grep manifesto
```

### Sessões antigas acumulando
```bash
# Limpeza manual via CLI
./ayla cleanup

# Ou via API
curl -X POST http://localhost:3001/api/cleanup
```

---

## 📊 Endpoints da API

| Método | Endpoint | Descrição |
|---|---|---|
| `GET` | `/health` | Status geral do sistema |
| `POST` | `/api/chat` | **Endpoint principal** (usado pelo plugin) |
| `GET` | `/api/stats` | Estatísticas de sessões |
| `GET` | `/api/sessions` | Listar sessões ativas |
| `GET` | `/api/history/:id` | Histórico de uma sessão |
| `DELETE` | `/api/history/:id` | Limpar sessão específica |
| `DELETE` | `/api/sessions/all` | Limpar todas as sessões |
| `POST` | `/api/cleanup` | Limpar sessões antigas (>7 dias) |

### Payload do `/api/chat`
```json
{
  "messages": [
    { "role": "user", "content": "Sua mensagem aqui" }
  ],
  "sessionId": "opcional_para_manter_historico",
  "forceContext": "dev | psych | mixed (opcional)"
}
```

---

**Versão:** 2.0.0 — IntelliJ Plugin + pm2 + Docker  
**Arquitetura:** Thin Client (plugin) / Fat Server (OpenClaw)  
**API:** `http://72.61.39.227:3001`

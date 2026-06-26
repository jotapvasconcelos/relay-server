const WebSocket = require("ws")

const PORT = process.env.PORT || 8080
const server = new WebSocket.Server({ port: PORT })

// guarda todas as salas
// salas[codigo] = { jogadores: [ws1, ws2], host: ws1 }
const salas = {}

// gera um código aleatório tipo "ABC123"
function gerarCodigo() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
  let codigo = ""
  for (let i = 0; i < 6; i++) {
    codigo += chars[Math.floor(Math.random() * chars.length)]
  }
  // garante que o código não existe ainda
  if (salas[codigo]) return gerarCodigo()
  return codigo
}

function enviar(ws, dados) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(dados))
  }
}

function broadcast(sala, dados, exceto = null) {
  sala.jogadores.forEach((jogador) => {
    if (jogador !== exceto) {
      enviar(jogador, dados)
    }
  })
}

server.on("connection", (ws) => {
  ws.sala = null
  ws.apelido = "Jogador"

  console.log("🟢 Novo cliente conectado")

  ws.on("message", (msg) => {
    let data
    try {
      data = JSON.parse(msg)
    } catch (e) {
      console.log("❌ Mensagem inválida:", msg)
      return
    }

    console.log("📨 Recebido:", data)

    switch (data.tipo) {

      // =====================
      // CRIAR SALA
      // =====================
      case "criar": {
        const codigo = gerarCodigo()

        salas[codigo] = {
          jogadores: [ws],
          host: ws
        }

        ws.sala = codigo
        ws.apelido = data.apelido || "Jogador"

        enviar(ws, {
          tipo: "sala_criada",
          codigo: codigo,
          mensagem: "Sala criada com sucesso!"
        })

        console.log(`🎮 Sala criada: ${codigo} | Host: ${ws.apelido}`)
        break
      }

      // =====================
      // ENTRAR NA SALA
      // =====================
      case "entrar": {
        const codigo = data.codigo?.toUpperCase()
        const sala = salas[codigo]

        if (!sala) {
          enviar(ws, {
            tipo: "erro",
            mensagem: "Sala não encontrada!"
          })
          return
        }

        if (sala.jogadores.length >= 4) {
          enviar(ws, {
            tipo: "erro",
            mensagem: "Sala cheia! (máximo 4 jogadores)"
          })
          return
        }

        sala.jogadores.push(ws)
        ws.sala = codigo
        ws.apelido = data.apelido || "Jogador"

        // avisa o novo jogador que entrou
        enviar(ws, {
          tipo: "entrou_na_sala",
          codigo: codigo,
          total: sala.jogadores.length,
          mensagem: "Você entrou na sala!"
        })

        // avisa todo mundo que alguém entrou
        broadcast(sala, {
          tipo: "jogador_entrou",
          apelido: ws.apelido,
          total: sala.jogadores.length
        }, ws)

        console.log(`👤 ${ws.apelido} entrou na sala: ${codigo} | Total: ${sala.jogadores.length}`)
        break
      }

      // =====================
      // RELAY (repassar dados entre jogadores)
      // =====================
      case "relay": {
        const sala = salas[ws.sala]
        if (!sala) return

        broadcast(sala, {
          tipo: "relay",
          de: ws.apelido,
          dados: data.dados
        }, ws)
        break
      }

      // =====================
      // CHAT
      // =====================
      case "chat": {
        const sala = salas[ws.sala]
        if (!sala) return

        broadcast(sala, {
          tipo: "chat",
          de: ws.apelido,
          mensagem: data.mensagem
        })

        console.log(`💬 [${ws.sala}] ${ws.apelido}: ${data.mensagem}`)
        break
      }

      // =====================
      // LISTAR JOGADORES DA SALA
      // =====================
      case "listar": {
        const sala = salas[ws.sala]
        if (!sala) return

        const lista = sala.jogadores.map((j) => j.apelido)

        enviar(ws, {
          tipo: "lista_jogadores",
          jogadores: lista
        })
        break
      }

      default:
        console.log("⚠️ Tipo desconhecido:", data.tipo)
    }
  })

  // =====================
  // QUANDO DESCONECTAR
  // =====================
  ws.on("close", () => {
    console.log(`🔴 ${ws.apelido} desconectou`)

    if (!ws.sala || !salas[ws.sala]) return

    const sala = salas[ws.sala]

    // remove o jogador da sala
    sala.jogadores = sala.jogadores.filter((j) => j !== ws)

    // avisa todo mundo que saiu
    broadcast(sala, {
      tipo: "jogador_saiu",
      apelido: ws.apelido,
      total: sala.jogadores.length
    })

    // se a sala ficou vazia, deleta
    if (sala.jogadores.length === 0) {
      delete salas[ws.sala]
      console.log(`🗑️ Sala deletada: ${ws.sala}`)
      return
    }

    // se o host saiu, passa pra outro
    if (sala.host === ws) {
      sala.host = sala.jogadores[0]
      enviar(sala.host, {
        tipo: "voce_e_o_host",
        mensagem: "Você agora é o host da sala!"
      })
      console.log(`👑 Novo host: ${sala.host.apelido}`)
    }
  })

  ws.on("error", (err) => {
    console.log("❌ Erro no WebSocket:", err.message)
  })
})

console.log(`🚀 Servidor rodando na porta ${PORT}`)

const WebSocket = require("ws")
const { randomUUID } = require("crypto")

const PORT = process.env.PORT || 8080
const server = new WebSocket.Server({ port: PORT })

const salas = {}

const SKINS_VALIDAS = ["green", "pink", "white"]

function gerarCodigo() {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    let codigo = ""

    for (let i = 0; i < 6; i++) {
        codigo += chars[Math.floor(Math.random() * chars.length)]
    }

    if (salas[codigo]) return gerarCodigo()
    return codigo
}

function validarSkin(skin) {
    return SKINS_VALIDAS.includes(skin) ? skin : "green"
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

function dadosJogador(jogador) {
    return {
        id: jogador.id,
        apelido: jogador.apelido,
        skin: jogador.skin
    }
}

server.on("connection", (ws) => {
    ws.sala = null
    ws.id = randomUUID()
    ws.apelido = "Jogador"
    ws.skin = "green"

    console.log("🟢 Novo cliente conectado:", ws.id)

    ws.on("message", (msg) => {
        let data

        try {
            data = JSON.parse(msg)
        } catch (e) {
            console.log("❌ Mensagem inválida")
            return
        }

        switch (data.tipo) {

            case "criar": {
                const codigo = gerarCodigo()

                ws.apelido = String(data.apelido || "Jogador").slice(0, 20)
                ws.skin = validarSkin(data.skin)

                salas[codigo] = {
                    jogadores: [ws],
                    host: ws
                }

                ws.sala = codigo

                enviar(ws, {
                    tipo: "sala_criada",
                    codigo: codigo,
                    id: ws.id,
                    skin: ws.skin,
                    mensagem: "Sala criada com sucesso!"
                })

                console.log(`🎮 Sala criada: ${codigo} | ${ws.apelido} | ${ws.skin}`)
                break
            }

            case "entrar": {
                const codigo = String(data.codigo || "").toUpperCase()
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
                        mensagem: "Sala cheia!"
                    })
                    return
                }

                if (ws.sala) {
                    enviar(ws, {
                        tipo: "erro",
                        mensagem: "Você já está em uma sala!"
                    })
                    return
                }

                ws.apelido = String(data.apelido || "Jogador").slice(0, 20)
                ws.skin = validarSkin(data.skin)
                ws.sala = codigo

                // Guarda os jogadores que já estavam na sala
                const jogadoresExistentes = sala.jogadores.map(dadosJogador)

                sala.jogadores.push(ws)

                // Confirma a entrada do novo jogador
                enviar(ws, {
                    tipo: "entrou_na_sala",
                    codigo: codigo,
                    id: ws.id,
                    skin: ws.skin,
                    total: sala.jogadores.length,
                    mensagem: "Você entrou na sala!"
                })

                // Envia os jogadores existentes para o novo jogador
                enviar(ws, {
                    tipo: "jogadores_iniciais",
                    jogadores: jogadoresExistentes
                })

                // Avisa os jogadores antigos sobre o novo jogador
                broadcast(sala, {
                    tipo: "jogador_entrou",
                    id: ws.id,
                    apelido: ws.apelido,
                    skin: ws.skin,
                    total: sala.jogadores.length
                }, ws)

                console.log(`👤 ${ws.apelido} entrou: ${codigo} | Skin: ${ws.skin}`)
                break
            }

            // Atualização de movimento e animação
            case "movimento": {
                const sala = salas[ws.sala]
                if (!sala) return

                if (!data.dados || typeof data.dados !== "object") return

                broadcast(sala, {
                    tipo: "estado_jogador",
                    id: ws.id,
                    dados: data.dados
                }, ws)

                break
            }

            // Relay mantido
            case "relay_join": {
                const codigo = String(data.codigo || "").toUpperCase()
                const sala = salas[codigo]

                if (!sala) {
                    enviar(ws, {
                        tipo: "erro",
                        mensagem: "Sala não encontrada no relay!"
                    })
                    return
                }

                if (ws.sala && ws.sala !== codigo) return

                ws.sala = codigo
                ws.apelido = String(data.apelido || "Jogador").slice(0, 20)
                ws.skin = validarSkin(data.skin)

                if (!sala.jogadores.includes(ws)) {
                    sala.jogadores.push(ws)
                }

                enviar(ws, {
                    tipo: "relay_joined",
                    mensagem: "Relay conectado!"
                })

                break
            }

            case "relay": {
                const sala = salas[ws.sala]
                if (!sala) return

                broadcast(sala, {
                    tipo: "relay",
                    dados: data.dados
                }, ws)

                break
            }

            case "chat": {
                const sala = salas[ws.sala]
                if (!sala) return

                broadcast(sala, {
                    tipo: "chat",
                    de: ws.apelido,
                    mensagem: data.mensagem
                })

                break
            }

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

    ws.on("close", () => {
        console.log(`🔴 ${ws.apelido} desconectou`)

        if (!ws.sala || !salas[ws.sala]) return

        const codigo = ws.sala
        const sala = salas[codigo]

        sala.jogadores = sala.jogadores.filter((j) => j !== ws)

        broadcast(sala, {
            tipo: "jogador_saiu",
            id: ws.id,
            apelido: ws.apelido,
            total: sala.jogadores.length
        })

        if (sala.jogadores.length === 0) {
            delete salas[codigo]
            console.log(`🗑️ Sala deletada: ${codigo}`)
            return
        }

        if (sala.host === ws) {
            sala.host = sala.jogadores[0]

            enviar(sala.host, {
                tipo: "voce_e_o_host",
                mensagem: "Você agora é o host!"
            })

            console.log(`👑 Novo host: ${sala.host.apelido}`)
        }
    })

    ws.on("error", (err) => {
        console.log("❌ Erro:", err.message)
    })
})

console.log(`🚀 Servidor rodando na porta ${PORT}`)

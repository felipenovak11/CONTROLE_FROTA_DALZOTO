import {
    observarLogin,
    entrar,
    sair,
    observarCaminhoes,
    salvarCaminhao,
    excluirCaminhao,
    excluirTodos
} from "./banco.js";

/* =========================================================
   DATAS E NÚMEROS (funções de apoio)
   ========================================================= */
const MS_POR_DIA = 24 * 60 * 60 * 1000;

// Quando um serviço passa a "Atenção"
const LIMITE_DIAS_ATENCAO = 30;
const LIMITE_KM_ATENCAO = 1000;

function hoje() {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// Date -> "aaaa-mm-dd" (formato do input type="date")
function paraISO(data) {
    const mes = String(data.getMonth() + 1).padStart(2, "0");
    const dia = String(data.getDate()).padStart(2, "0");
    return `${data.getFullYear()}-${mes}-${dia}`;
}

// "aaaa-mm-dd" -> Date (no horário local, sem erro de fuso)
function lerData(texto) {
    const [ano, mes, dia] = texto.split("-").map(Number);
    return new Date(ano, mes - 1, dia);
}

function formatarData(texto) {
    return lerData(texto).toLocaleDateString("pt-BR");
}

function formatarKm(numero) {
    return `${Number(numero).toLocaleString("pt-BR")} km`;
}

// Soma meses sem estourar o fim do mês (31/01 + 1 mês = 28/02)
function somarMeses(texto, meses) {
    const data = lerData(texto);
    const dia = data.getDate();

    data.setDate(1);
    data.setMonth(data.getMonth() + meses);

    const ultimoDia = new Date(data.getFullYear(), data.getMonth() + 1, 0).getDate();
    data.setDate(Math.min(dia, ultimoDia));

    return data;
}


/* =========================================================
   CLASSE CAMINHAO
   ========================================================= */
class Caminhao {
    constructor(dados) {
        this.placa = String(dados.placa);
        this.modelo = String(dados.modelo);
        this.ano = dados.ano ? parseInt(dados.ano, 10) : null;
        this.motorista = dados.motorista ? String(dados.motorista) : "";
        this.km = parseInt(dados.km, 10);

        this.revData = dados.revData;
        this.revKm = parseInt(dados.revKm, 10);
        this.revIntKm = parseInt(dados.revIntKm, 10);
        this.revIntMes = parseInt(dados.revIntMes, 10);

        this.oleoData = dados.oleoData;
        this.oleoKm = parseInt(dados.oleoKm, 10);
        this.oleoIntKm = parseInt(dados.oleoIntKm, 10);
        this.oleoIntMes = parseInt(dados.oleoIntMes, 10);

        // Pneus: caminhões salvos antes dessa versão podem não ter esses dados
        ["pneuD", "pneuT"].forEach((p) => {
            this[p + "Data"] = dados[p + "Data"] || null;
            this[p + "Km"] = lerNumero(dados[p + "Km"]);
            this[p + "IntKm"] = lerNumero(dados[p + "IntKm"]);
            this[p + "IntMes"] = lerNumero(dados[p + "IntMes"]);
        });
    }

    // prefixo: "rev" (revisão) ou "oleo" (troca de óleo)
    // O próximo serviço vence pelo que chegar primeiro: data ou km
    calcularServico(prefixo) {
        // Sem registro (caminhão antigo, sem dados de pneus)
        if (!this[prefixo + "Data"]) {
            return null;
        }

        const proxData = somarMeses(this[prefixo + "Data"], this[prefixo + "IntMes"]);
        const proxKm = this[prefixo + "Km"] + this[prefixo + "IntKm"];

        const dias = Math.round((proxData - hoje()) / MS_POR_DIA);
        const kmRestante = proxKm - this.km;

        let situacao = "ok";

        if (dias < 0 || kmRestante < 0) {
            situacao = "bad";
        } else if (dias <= LIMITE_DIAS_ATENCAO || kmRestante <= LIMITE_KM_ATENCAO) {
            situacao = "warn";
        }

        return { proxData: paraISO(proxData), proxKm, dias, kmRestante, situacao };
    }

    // Pior situação entre revisão e óleo
    situacaoGeral() {
        const ordem = { ok: 0, warn: 1, bad: 2 };
        let pior = "ok";

        SERVICOS.forEach((servico) => {
            const calculo = this.calcularServico(servico.prefixo);

            if (calculo && ordem[calculo.situacao] > ordem[pior]) {
                pior = calculo.situacao;
            }
        });

        return pior;
    }
}

const ORDEM_SITUACAO = { ok: 0, warn: 1, bad: 2 };

// Serviços acompanhados em cada caminhão
const SERVICOS = [
    { prefixo: "rev", nome: "Revisão" },
    { prefixo: "oleo", nome: "Troca de óleo" },
    { prefixo: "pneuD", nome: "Troca de pneus dianteiros" },
    { prefixo: "pneuT", nome: "Troca de pneus traseiros" }
];

// Texto vazio vira null; o resto vira número inteiro
function lerNumero(valor) {
    if (valor === undefined || valor === null || valor === "") {
        return null;
    }

    return parseInt(valor, 10);
}


// Lista de caminhões
const listaDeCaminhoes = [];


// Controla o modo de edição
// null = cadastro
// número = índice do caminhão em edição
let indiceEdicao = null;

// Placa do caminhão que está em edição (o índice pode mudar quando o banco atualiza)
let placaEdicao = null;

// Placa do caminhão que está tendo o km atualizado
let placaKm = null;


// Elementos do HTML
const formCaminhao = document.getElementById("caminhao-form");
const btnLimparTudo = document.getElementById("limpar-tabela");
const resumoFrotaEl = document.getElementById("resumo-frota");
const btnSalvar = document.getElementById("btn-salvar");
const btnCancelarEdicao = document.getElementById("btn-cancelar-edicao");
const campoPlacaEl = document.getElementById("placa");
const sugestoesEl = document.getElementById("sugestoes");
const filtroSituacaoEl = document.getElementById("filtro-situacao");
const toastContainerEl = document.getElementById("toast-container");

// Campos do formulário: cada um sabe seu tipo e o texto de erro
const CAMPOS = [
    { chave: "placa", id: "placa", tipo: "placa", rotulo: "a placa" },
    { chave: "modelo", id: "modelo", tipo: "texto", rotulo: "a marca e o modelo" },
    { chave: "ano", id: "ano", tipo: "ano", rotulo: "o ano", opcional: true },
    { chave: "motorista", id: "motorista", tipo: "texto", rotulo: "o motorista", opcional: true },
    { chave: "km", id: "km", tipo: "km", rotulo: "o km atual" },
    { chave: "revData", id: "rev-data", tipo: "data", rotulo: "a data da última revisão" },
    { chave: "revKm", id: "rev-km", tipo: "km", rotulo: "o km da última revisão" },
    { chave: "revIntKm", id: "rev-int-km", tipo: "intervalo", rotulo: "o intervalo de revisão em km" },
    { chave: "revIntMes", id: "rev-int-mes", tipo: "intervalo", rotulo: "o intervalo de revisão em meses" },
    { chave: "oleoData", id: "oleo-data", tipo: "data", rotulo: "a data da última troca de óleo" },
    { chave: "oleoKm", id: "oleo-km", tipo: "km", rotulo: "o km da última troca de óleo" },
    { chave: "oleoIntKm", id: "oleo-int-km", tipo: "intervalo", rotulo: "o intervalo de troca de óleo em km" },
    { chave: "oleoIntMes", id: "oleo-int-mes", tipo: "intervalo", rotulo: "o intervalo de troca de óleo em meses" },
    { chave: "pneuDData", id: "pneu-d-data", tipo: "data", rotulo: "a data da última troca dos pneus dianteiros" },
    { chave: "pneuDKm", id: "pneu-d-km", tipo: "km", rotulo: "o km da última troca dos pneus dianteiros" },
    { chave: "pneuDIntKm", id: "pneu-d-int-km", tipo: "intervalo", rotulo: "o intervalo de troca dos pneus dianteiros em km" },
    { chave: "pneuDIntMes", id: "pneu-d-int-mes", tipo: "intervalo", rotulo: "o intervalo de troca dos pneus dianteiros em meses" },
    { chave: "pneuTData", id: "pneu-t-data", tipo: "data", rotulo: "a data da última troca dos pneus traseiros" },
    { chave: "pneuTKm", id: "pneu-t-km", tipo: "km", rotulo: "o km da última troca dos pneus traseiros" },
    { chave: "pneuTIntKm", id: "pneu-t-int-km", tipo: "intervalo", rotulo: "o intervalo de troca dos pneus traseiros em km" },
    { chave: "pneuTIntMes", id: "pneu-t-int-mes", tipo: "intervalo", rotulo: "o intervalo de troca dos pneus traseiros em meses" }
];

function elementoDoCampo(campo) {
    return document.getElementById(campo.id);
}


/* =========================================================
   TOAST (substitui o alert)
   tipos: success | danger | warning | info
   ========================================================= */
function mostrarToast(mensagem, tipo = "success") {
    const toastEl = document.createElement("div");

    // text-bg-warning e text-bg-info usam texto escuro; os demais, claro
    toastEl.className = `toast align-items-center text-bg-${tipo} border-0`;
    toastEl.setAttribute("role", tipo === "danger" ? "alert" : "status");

    const flex = document.createElement("div");
    flex.className = "d-flex";

    const corpo = document.createElement("div");
    corpo.className = "toast-body";
    corpo.textContent = mensagem;

    const fechar = document.createElement("button");
    fechar.type = "button";
    fechar.className = "btn-close me-2 m-auto";
    fechar.setAttribute("data-bs-dismiss", "toast");
    fechar.setAttribute("aria-label", "Fechar");

    if (tipo === "success" || tipo === "danger") {
        fechar.classList.add("btn-close-white");
    }

    flex.appendChild(corpo);
    flex.appendChild(fechar);
    toastEl.appendChild(flex);
    toastContainerEl.appendChild(toastEl);

    const toast = new bootstrap.Toast(toastEl, { delay: 3500 });

    // Remove o elemento do HTML depois que o toast some
    toastEl.addEventListener("hidden.bs.toast", function () {
        toastEl.remove();
    });

    toast.show();
}


/* =========================================================
   MODAL DE CONFIRMAÇÃO (substitui o confirm)
   ========================================================= */
const modalConfirmacaoEl = document.getElementById("modal-confirmacao");
const modalConfirmacao = new bootstrap.Modal(modalConfirmacaoEl);
const confirmacaoTituloEl = document.getElementById("confirmacao-titulo");
const confirmacaoMensagemEl = document.getElementById("confirmacao-mensagem");
const confirmacaoOkEl = document.getElementById("confirmacao-ok");

let acaoConfirmada = null;

function pedirConfirmacao({ titulo, mensagem, textoBotao, aoConfirmar }) {
    confirmacaoTituloEl.textContent = titulo;
    confirmacaoMensagemEl.textContent = mensagem;
    confirmacaoOkEl.textContent = textoBotao;
    acaoConfirmada = aoConfirmar;

    modalConfirmacao.show();
}

confirmacaoOkEl.addEventListener("click", function () {
    const acao = acaoConfirmada;
    acaoConfirmada = null;

    modalConfirmacao.hide();

    if (acao) {
        acao();
    }
});

// Foco no botão de confirmar ao abrir (Enter confirma, Esc cancela)
modalConfirmacaoEl.addEventListener("shown.bs.modal", function () {
    confirmacaoOkEl.focus();
});

modalConfirmacaoEl.addEventListener("hidden.bs.modal", function () {
    acaoConfirmada = null;
});


/* =========================================================
   MODAL PARA ATUALIZAR O KM
   ========================================================= */
const modalKmEl = document.getElementById("modal-km");
const modalKm = new bootstrap.Modal(modalKmEl);
const kmRotuloEl = document.getElementById("km-rotulo");
const kmNovoEl = document.getElementById("km-novo");
const kmOkEl = document.getElementById("km-ok");

function abrirModalKm(index) {
    const caminhao = listaDeCaminhoes[index];

    placaKm = caminhao.placa;
    kmRotuloEl.textContent = `Km atual do caminhão ${caminhao.placa}:`;
    kmNovoEl.value = caminhao.km;
    kmNovoEl.classList.remove("is-invalid");

    modalKm.show();
}

modalKmEl.addEventListener("shown.bs.modal", function () {
    kmNovoEl.focus();
    kmNovoEl.select();
});

async function salvarNovoKm() {
    const caminhao = listaDeCaminhoes.find((c) => c.placa === placaKm);

    if (!caminhao) {
        modalKm.hide();
        return;
    }

    const novoKm = Number(kmNovoEl.value);

    if (kmNovoEl.value.trim() === "" || !Number.isInteger(novoKm) || novoKm < 0) {
        kmNovoEl.classList.add("is-invalid");
        mostrarToast("Digite um número inteiro de km, maior ou igual a zero.", "warning");
        return;
    }

    if (novoKm < caminhao.km) {
        kmNovoEl.classList.add("is-invalid");
        mostrarToast(`O km não pode ser menor que o atual (${formatarKm(caminhao.km)}).`, "warning");
        return;
    }

    modalKm.hide();

    const atualizado = new Caminhao({ ...caminhao, km: novoKm });

    await gravar(atualizado, `Km de ${caminhao.placa} atualizado para ${formatarKm(novoKm)}.`);
}

kmOkEl.addEventListener("click", salvarNovoKm);

kmNovoEl.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
        event.preventDefault();
        salvarNovoKm();
    }
});


/* =========================================================
   MODAL PARA REGISTRAR UM SERVIÇO FEITO HOJE
   ========================================================= */
const modalServicoEl = document.getElementById("modal-servico");
const modalServico = new bootstrap.Modal(modalServicoEl);
const servicoTipoEl = document.getElementById("servico-tipo");
const servicoRotuloEl = document.getElementById("servico-rotulo");
const servicoOkEl = document.getElementById("servico-ok");

let placaServico = null;

SERVICOS.forEach((servico) => {
    const opcao = document.createElement("option");
    opcao.value = servico.prefixo;
    opcao.textContent = servico.nome;
    servicoTipoEl.appendChild(opcao);
});

function abrirModalServico(index) {
    const caminhao = listaDeCaminhoes[index];

    placaServico = caminhao.placa;
    servicoRotuloEl.textContent =
        `Será registrado hoje (${hoje().toLocaleDateString("pt-BR")}), ` +
        `com o km atual do caminhão ${caminhao.placa}: ${formatarKm(caminhao.km)}.`;

    modalServico.show();
}

servicoOkEl.addEventListener("click", function () {
    const placa = placaServico;

    modalServico.hide();
    registrarServico(placa, servicoTipoEl.value);
});


/* =========================================================
   BANCO DE DADOS (FIREBASE) E LOGIN
   ========================================================= */
const telaLoginEl = document.getElementById("tela-login");
const appEl = document.getElementById("app");
const formLoginEl = document.getElementById("login-form");
const loginEmailEl = document.getElementById("login-email");
const loginSenhaEl = document.getElementById("login-senha");
const loginErroEl = document.getElementById("login-erro");
const btnEntrarEl = document.getElementById("btn-entrar");
const btnSairEl = document.getElementById("btn-sair");
const usuarioEmailEl = document.getElementById("usuario-email");

// Função que para de observar o banco (usada ao sair)
let pararObservacao = null;


// Avisa o usuário quando o banco recusa ou falha
function falhaBanco(erro) {
    console.error("Erro no banco de dados:", erro);

    if (erro && erro.code === "permission-denied") {
        mostrarToast("Sem permissão no banco de dados. Verifique o login e as regras do Firestore.", "danger");
    } else {
        mostrarToast("Não foi possível falar com o banco de dados. Verifique a conexão.", "danger");
    }
}


// Salva no banco e avisa. Retorna true se deu certo.
// A tabela se atualiza sozinha quando o banco confirma a mudança.
async function gravar(caminhao, mensagem, placaAntiga = null) {
    try {
        await salvarCaminhao(caminhao, placaAntiga);
        mostrarToast(mensagem, "success");
        return true;
    } catch (erro) {
        falhaBanco(erro);
        return false;
    }
}


// Chamada toda vez que o banco manda a lista atualizada
function aoReceberCaminhoes(lista) {
    listaDeCaminhoes.length = 0;

    lista.forEach((obj) => {
        listaDeCaminhoes.push(new Caminhao(obj));
    });

    listaDeCaminhoes.sort((a, b) => a.placa.localeCompare(b.placa));

    // O índice do caminhão em edição pode ter mudado
    if (placaEdicao !== null) {
        indiceEdicao = listaDeCaminhoes.findIndex((c) => c.placa === placaEdicao);

        if (indiceEdicao === -1) {
            sairDoModoEdicao();
            mostrarToast("O caminhão que estava sendo editado foi removido.", "warning");
        }
    }

    atualizarInterface();
}


function mensagemDeLogin(erro) {
    const mensagens = {
        "auth/invalid-credential": "E-mail ou senha incorretos.",
        "auth/invalid-email": "Digite um e-mail válido.",
        "auth/missing-password": "Digite a senha.",
        "auth/too-many-requests": "Muitas tentativas. Aguarde um pouco e tente de novo.",
        "auth/network-request-failed": "Sem conexão com a internet."
    };

    return mensagens[erro.code] || "Não foi possível entrar. Tente novamente.";
}

formLoginEl.addEventListener("submit", async function (event) {
    event.preventDefault();

    loginErroEl.textContent = "";
    btnEntrarEl.disabled = true;

    try {
        await entrar(loginEmailEl.value.trim(), loginSenhaEl.value);
        formLoginEl.reset();
    } catch (erro) {
        loginErroEl.textContent = mensagemDeLogin(erro);
    }

    btnEntrarEl.disabled = false;
});

btnSairEl.addEventListener("click", function () {
    sair();
});


// Mostra o login ou o sistema, conforme a pessoa estar ou não conectada
function iniciarSistema() {
    observarLogin(function (usuario) {
        if (pararObservacao) {
            pararObservacao();
            pararObservacao = null;
        }

        if (!usuario) {
            listaDeCaminhoes.length = 0;
            sairDoModoEdicao();

            appEl.hidden = true;
            telaLoginEl.hidden = false;
            return;
        }

        telaLoginEl.hidden = true;
        appEl.hidden = false;
        usuarioEmailEl.textContent = usuario.email;

        pararObservacao = observarCaminhoes(aoReceberCaminhoes, falhaBanco);
    });
}


/* =========================================================
   FORMULÁRIO
   ========================================================= */

// Marca um campo com erro, avisa e leva o foco até ele
function invalidarCampo(campo, mensagem) {
    campo.classList.add("campo-invalido");
    campo.focus();
    mostrarToast(mensagem, "warning");
}

function limparErros() {
    CAMPOS.forEach((campo) => {
        elementoDoCampo(campo).classList.remove("campo-invalido");
    });
}

// Remove a marcação de erro ao digitar
CAMPOS.forEach((campo) => {
    elementoDoCampo(campo).addEventListener("input", function () {
        elementoDoCampo(campo).classList.remove("campo-invalido");
    });
});


// Valida o formulário. Retorna os dados prontos ou null se houver erro.
function validarFormulario() {
    const dados = {};
    const anoAtual = new Date().getFullYear();

    for (const campo of CAMPOS) {
        const el = elementoDoCampo(campo);
        const valor = el.value.trim();

        if (!valor) {
            if (campo.opcional) {
                dados[campo.chave] = "";
                continue;
            }

            invalidarCampo(el, `Preencha ${campo.rotulo}.`);
            return null;
        }

        if (campo.tipo === "placa") {
            // Aceita o padrão antigo (ABC1234) e o Mercosul (ABC1D23)
            const placa = valor.toUpperCase().replace(/[-\s]/g, "");

            if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(placa)) {
                invalidarCampo(el, "Informe uma placa válida, como ABC1D23 ou ABC-1234.");
                return null;
            }

            dados[campo.chave] = placa;
        } else if (campo.tipo === "ano") {
            const ano = Number(valor);

            if (!Number.isInteger(ano) || ano < 1980 || ano > anoAtual + 1) {
                invalidarCampo(el, `O ano deve estar entre 1980 e ${anoAtual + 1}.`);
                return null;
            }

            dados[campo.chave] = ano;
        } else if (campo.tipo === "km") {
            const numero = Number(valor);

            if (!Number.isInteger(numero) || numero < 0) {
                invalidarCampo(el, `Informe ${campo.rotulo} como número inteiro, maior ou igual a zero.`);
                return null;
            }

            dados[campo.chave] = numero;
        } else if (campo.tipo === "intervalo") {
            const numero = Number(valor);

            if (!Number.isInteger(numero) || numero <= 0) {
                invalidarCampo(el, `Informe ${campo.rotulo} como número inteiro maior que zero.`);
                return null;
            }

            dados[campo.chave] = numero;
        } else if (campo.tipo === "data") {
            if (lerData(valor) > hoje()) {
                invalidarCampo(el, `${campo.rotulo.charAt(0).toUpperCase()}${campo.rotulo.slice(1)} não pode ser no futuro.`);
                return null;
            }

            dados[campo.chave] = valor;
        } else {
            dados[campo.chave] = valor;
        }
    }

    // O km de um serviço já feito não pode ser maior que o km atual
    for (const servico of SERVICOS) {
        if (dados[servico.prefixo + "Km"] > dados.km) {
            const campoKm = CAMPOS.find((c) => c.chave === servico.prefixo + "Km");

            invalidarCampo(
                elementoDoCampo(campoKm),
                `O km da ${servico.nome.toLowerCase()} não pode ser maior que o km atual.`
            );
            return null;
        }
    }

    return dados;
}


// Valores padrão do formulário (intervalos comuns e datas de hoje)
function preencherPadroes() {
    document.getElementById("rev-int-km").value = 20000;
    document.getElementById("rev-int-mes").value = 6;
    document.getElementById("oleo-int-km").value = 10000;
    document.getElementById("oleo-int-mes").value = 6;
}


// Volta o formulário ao modo cadastro
function sairDoModoEdicao() {
    indiceEdicao = null;
    placaEdicao = null;
    btnSalvar.textContent = "Cadastrar caminhão";
    btnCancelarEdicao.hidden = true;
    formCaminhao.reset();
    preencherPadroes();
    limparErros();
}


// Cadastro e edição de caminhões
formCaminhao.addEventListener("submit", async function (event) {
    event.preventDefault();

    const dados = validarFormulario();

    if (!dados) {
        return;
    }

    // Placa não pode se repetir
    const placaRepetida = listaDeCaminhoes.some((caminhao, index) => {
        return caminhao.placa === dados.placa && index !== indiceEdicao;
    });

    if (placaRepetida) {
        invalidarCampo(campoPlacaEl, `Já existe um caminhão cadastrado com a placa ${dados.placa}.`);
        return;
    }

    const novoCaminhao = new Caminhao(dados);
    const editando = indiceEdicao !== null;
    const placaAntiga = editando ? listaDeCaminhoes[indiceEdicao].placa : null;

    const mensagem = editando
        ? `Caminhão ${novoCaminhao.placa} foi atualizado.`
        : `Caminhão ${novoCaminhao.placa} foi cadastrado.`;

    // Evita clique duplo enquanto grava no banco
    btnSalvar.disabled = true;
    const salvou = await gravar(novoCaminhao, mensagem, placaAntiga);
    btnSalvar.disabled = false;

    if (!salvou) {
        return;
    }

    // Restaura o modo cadastro e limpa o formulário
    sairDoModoEdicao();
    sugestoesEl.classList.remove("ativo");
    atualizarInterface();

    // Pronto para cadastrar o próximo
    campoPlacaEl.focus();
});


// Cancelar edição
btnCancelarEdicao.addEventListener("click", function () {
    sairDoModoEdicao();
    atualizarInterface();
    mostrarToast("Edição cancelada.", "info");
});


// Preenche o formulário com os dados do caminhão escolhido
function prepararEdicao(index) {
    const caminhao = listaDeCaminhoes[index];

    indiceEdicao = index;
    placaEdicao = caminhao.placa;
    limparErros();

    CAMPOS.forEach((campo) => {
        const valor = caminhao[campo.chave];

        elementoDoCampo(campo).value = valor === null || valor === undefined ? "" : valor;
    });

    btnSalvar.textContent = "Salvar alterações";
    btnCancelarEdicao.hidden = false;

    sugestoesEl.classList.remove("ativo");
    atualizarInterface();

    formCaminhao.scrollIntoView({ behavior: "smooth", block: "start" });
    campoPlacaEl.focus();
}


// Remover caminhão (pede confirmação no modal)
function removerCaminhao(index) {
    const caminhao = listaDeCaminhoes[index];

    pedirConfirmacao({
        titulo: "Remover caminhão",
        mensagem: `Deseja remover o caminhão ${caminhao.placa} (${caminhao.modelo})? Esta ação não pode ser desfeita.`,
        textoBotao: "Remover",
        aoConfirmar: async function () {
            try {
                await excluirCaminhao(caminhao.placa);

                if (placaEdicao === caminhao.placa) {
                    sairDoModoEdicao();
                }

                mostrarToast(`Caminhão ${caminhao.placa} foi removido.`, "danger");
            } catch (erro) {
                falhaBanco(erro);
            }
        }
    });
}


// Registra que o serviço foi feito hoje, no km atual do caminhão
async function registrarServico(placa, prefixo) {
    const caminhao = listaDeCaminhoes.find((c) => c.placa === placa);

    if (!caminhao) {
        return;
    }

    const nome = SERVICOS.find((servico) => servico.prefixo === prefixo).nome;
    const atualizado = new Caminhao({ ...caminhao });

    atualizado[prefixo + "Data"] = paraISO(hoje());
    atualizado[prefixo + "Km"] = caminhao.km;

    await gravar(atualizado, `${nome} de ${placa} registrada em ${formatarKm(caminhao.km)}.`);
}


// Limpar todos os caminhões (pede confirmação no modal)
btnLimparTudo.addEventListener("click", function () {
    const quantidade = listaDeCaminhoes.length;

    if (quantidade === 0) {
        mostrarToast("A tabela já está vazia.", "info");
        return;
    }

    pedirConfirmacao({
        titulo: "Limpar tudo",
        mensagem: `Tem certeza que deseja remover os ${quantidade} caminhão(ões) cadastrados? Esta ação não pode ser desfeita.`,
        textoBotao: "Limpar tudo",
        aoConfirmar: async function () {
            try {
                await excluirTodos(listaDeCaminhoes.map((c) => c.placa));

                sairDoModoEdicao();
                mostrarToast("Todos os caminhões foram removidos.", "danger");
            } catch (erro) {
                falhaBanco(erro);
            }
        }
    });
});


/* =========================================================
   TABELA, RESUMO E BUSCA
   ========================================================= */

// Filtrar pelo que foi digitado na placa e pela situação escolhida
// (a lista original não é alterada)
function obterCaminhoesFiltrados() {
    // Durante a edição a tabela completa é mantida
    if (indiceEdicao !== null) {
        return listaDeCaminhoes.slice();
    }

    const termo = campoPlacaEl.value.trim().toLowerCase().replace(/-/g, "");
    const situacao = filtroSituacaoEl.value;

    return listaDeCaminhoes.filter((caminhao) => {
        const texto = `${caminhao.placa} ${caminhao.modelo} ${caminhao.motorista}`.toLowerCase();

        const passaBusca = texto.includes(termo);
        const passaSituacao = !situacao || caminhao.situacaoGeral() === situacao;

        return passaBusca && passaSituacao;
    });
}


// Resumo da frota (somente itens visíveis)
function atualizarResumo() {
    const visiveis = obterCaminhoesFiltrados();
    const contagem = { bad: 0, warn: 0, ok: 0 };

    visiveis.forEach((caminhao) => {
        contagem[caminhao.situacaoGeral()]++;
    });

    resumoFrotaEl.textContent =
        `Frota: ${visiveis.length} caminhão(ões) | ` +
        `${contagem.bad} vencido(s) | ${contagem.warn} em atenção | ${contagem.ok} em dia`;
}


// Cria uma célula de texto simples
function criarCelula(texto, rotulo) {
    const celula = document.createElement("td");
    celula.textContent = texto;

    // O rótulo aparece acima do valor na tela do celular
    if (rotulo) {
        celula.dataset.rotulo = rotulo;
    }

    return celula;
}


// Cria uma linha de texto pequeno dentro de uma célula
function criarDetalhe(texto) {
    const detalhe = document.createElement("span");
    detalhe.className = "detalhe";
    detalhe.textContent = texto;
    return detalhe;
}


// Célula de um serviço: último registro, próximo vencimento, prazos e selo
function criarCelulaServico(caminhao, servico) {
    const celula = document.createElement("td");
    const p = servico.prefixo;

    celula.dataset.rotulo = servico.nome;

    const calculo = caminhao.calcularServico(p);

    if (!calculo) {
        celula.appendChild(criarDetalhe("Sem registro. Clique em Editar para informar."));
        return celula;
    }

    celula.appendChild(criarDetalhe(
        `Última: ${formatarData(caminhao[p + "Data"])} aos ${formatarKm(caminhao[p + "Km"])}`
    ));

    const proxima = document.createElement("strong");
    proxima.textContent = `Próxima: ${formatarData(calculo.proxData)} ou ${formatarKm(calculo.proxKm)}`;
    celula.appendChild(proxima);

    let prazoDias;

    if (calculo.dias < 0) {
        prazoDias = `venceu há ${-calculo.dias} dia(s)`;
    } else if (calculo.dias === 0) {
        prazoDias = "vence hoje";
    } else {
        prazoDias = `faltam ${calculo.dias} dia(s)`;
    }

    const prazoKm = calculo.kmRestante < 0
        ? `passou ${formatarKm(-calculo.kmRestante)}`
        : `faltam ${formatarKm(calculo.kmRestante)}`;

    celula.appendChild(criarDetalhe(`${prazoDias}; ${prazoKm}`));

    const selo = document.createElement("span");
    const estilos = {
        ok: ["success", "Em dia"],
        warn: ["warning", "Atenção"],
        bad: ["danger", "Vencida"]
    };

    selo.className = `badge text-bg-${estilos[calculo.situacao][0]} mt-1`;
    selo.textContent = estilos[calculo.situacao][1];
    celula.appendChild(selo);

    return celula;
}


// Cria um botão de ação da tabela
function criarBotaoAcao(texto, classe, rotulo, aoClicar) {
    const botao = document.createElement("button");

    botao.type = "button";
    botao.textContent = texto;
    botao.classList.add(classe);
    botao.setAttribute("aria-label", rotulo);
    botao.addEventListener("click", aoClicar);

    return botao;
}


// Renderizar a tabela de caminhões
function renderizarTabela() {
    const tabelaBody = document.querySelector("#tabela-caminhoes tbody");

    tabelaBody.innerHTML = "";

    // Desativa "Limpar Tudo" quando não há nada para limpar
    btnLimparTudo.disabled = listaDeCaminhoes.length === 0;

    // Os mais urgentes aparecem primeiro
    const caminhoesVisiveis = obterCaminhoesFiltrados().sort((a, b) => {
        return ORDEM_SITUACAO[b.situacaoGeral()] - ORDEM_SITUACAO[a.situacaoGeral()];
    });

    // Mensagem quando não há itens para exibir
    if (caminhoesVisiveis.length === 0) {
        const linhaVazia = document.createElement("tr");
        const celulaVazia = document.createElement("td");

        celulaVazia.colSpan = 7;
        celulaVazia.classList.add("mensagem-vazia");
        celulaVazia.textContent = listaDeCaminhoes.length === 0
            ? "Nenhum caminhão cadastrado. Preencha o formulário acima para adicionar o primeiro."
            : "Caminhão não localizado.";

        linhaVazia.appendChild(celulaVazia);
        tabelaBody.appendChild(linhaVazia);
        return;
    }

    caminhoesVisiveis.forEach((caminhao) => {
        // Índice real na lista original (necessário para editar/remover)
        const index = listaDeCaminhoes.indexOf(caminhao);

        const linha = document.createElement("tr");

        // Destaca a linha que está sendo editada
        if (index === indiceEdicao) {
            linha.classList.add("em-edicao");
        }

        // Célula do caminhão: placa, modelo e motorista
        const celulaCaminhao = document.createElement("td");

        const placaTag = document.createElement("span");
        placaTag.className = "placa-tag";
        placaTag.textContent = caminhao.placa;
        celulaCaminhao.appendChild(placaTag);

        const modelo = caminhao.ano ? `${caminhao.modelo} (${caminhao.ano})` : caminhao.modelo;
        celulaCaminhao.appendChild(criarDetalhe(modelo));
        celulaCaminhao.appendChild(criarDetalhe(
            caminhao.motorista ? `Motorista: ${caminhao.motorista}` : "Sem motorista definido"
        ));

        // Coluna de ações
        const celulaAcoes = document.createElement("td");
        const acoes = document.createElement("div");
        acoes.className = "acoes";

        acoes.appendChild(criarBotaoAcao("Registrar serviço", "btn-acao",
            `Registrar serviço feito no caminhão ${caminhao.placa}`,
            function () { abrirModalServico(index); }));

        acoes.appendChild(criarBotaoAcao("Atualizar km", "btn-acao",
            `Atualizar km de ${caminhao.placa}`,
            function () { abrirModalKm(index); }));

        acoes.appendChild(criarBotaoAcao("Editar", "btn-editar",
            `Editar ${caminhao.placa}`,
            function () { prepararEdicao(index); }));

        acoes.appendChild(criarBotaoAcao("Remover", "btn-remover",
            `Remover ${caminhao.placa}`,
            function () { removerCaminhao(index); }));

        celulaAcoes.appendChild(acoes);

        // Adiciona todas as células à linha
        linha.appendChild(celulaCaminhao);
        linha.appendChild(criarCelula(formatarKm(caminhao.km), "Km atual"));

        SERVICOS.forEach((servico) => {
            linha.appendChild(criarCelulaServico(caminhao, servico));
        });

        linha.appendChild(celulaAcoes);

        tabelaBody.appendChild(linha);
    });
}


// Atualizar toda a interface
function atualizarInterface() {
    renderizarTabela();
    atualizarResumo();
}

filtroSituacaoEl.addEventListener("change", function () {
    atualizarInterface();
});


/* =========================================================
   SUGESTÕES DO CAMPO PLACA
   ========================================================= */

// Exibe sugestões de caminhões já cadastrados com base no que foi digitado
function atualizarSugestoes() {
    sugestoesEl.innerHTML = "";

    const termo = campoPlacaEl.value.trim();

    if (!termo || indiceEdicao !== null) {
        sugestoesEl.classList.remove("ativo");
        return;
    }

    // No máximo 5 sugestões
    const encontrados = obterCaminhoesFiltrados().slice(0, 5);

    if (encontrados.length === 0) {
        sugestoesEl.classList.remove("ativo");
        return;
    }

    encontrados.forEach((caminhao) => {
        const item = document.createElement("li");
        item.textContent = `${caminhao.placa} - ${caminhao.modelo}`;

        // mousedown evita que o input perca o foco antes do clique
        item.addEventListener("mousedown", function (event) {
            event.preventDefault();
            campoPlacaEl.value = caminhao.placa;
            sugestoesEl.classList.remove("ativo");
            atualizarInterface();
        });

        sugestoesEl.appendChild(item);
    });

    sugestoesEl.classList.add("ativo");
}


// Digitação em tempo real no campo Placa: sugestões + tabela + resumo
campoPlacaEl.addEventListener("input", function () {
    atualizarSugestoes();
    atualizarInterface();
});

// Fecha as sugestões ao sair do campo ou pressionar Esc
campoPlacaEl.addEventListener("blur", function () {
    sugestoesEl.classList.remove("ativo");
});

campoPlacaEl.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
        sugestoesEl.classList.remove("ativo");
    }
});


/* =========================================================
   EXPORTAR PARA CSV (cópia dos dados para abrir no Excel)
   ========================================================= */
const btnExportarEl = document.getElementById("btn-exportar");

// Prepara um valor para o CSV: aspas duplicadas e proteção contra fórmulas
function celulaCsv(valor) {
    let texto = String(valor ?? "");

    // Texto que começa com = + - @ viraria fórmula no Excel
    if (/^[=+\-@\t\r]/.test(texto)) {
        texto = "'" + texto;
    }

    return `"${texto.replace(/"/g, '""')}"`;
}

function exportarCsv() {
    if (listaDeCaminhoes.length === 0) {
        mostrarToast("Não há caminhões para exportar.", "info");
        return;
    }

    const situacoes = { ok: "Em dia", warn: "Atenção", bad: "Vencida" };

    const cabecalho = ["Placa", "Marca e modelo", "Ano", "Motorista", "Km atual"];

    SERVICOS.forEach((servico) => {
        cabecalho.push(
            `${servico.nome} - data da última`,
            `${servico.nome} - km da última`,
            `${servico.nome} - data da próxima`,
            `${servico.nome} - km da próxima`,
            `${servico.nome} - situação`
        );
    });

    const linhas = listaDeCaminhoes.map((caminhao) => {
        const linha = [
            caminhao.placa,
            caminhao.modelo,
            caminhao.ano ?? "",
            caminhao.motorista,
            caminhao.km
        ];

        SERVICOS.forEach((servico) => {
            const calculo = caminhao.calcularServico(servico.prefixo);

            if (!calculo) {
                linha.push("", "", "", "", "Sem registro");
                return;
            }

            linha.push(
                formatarData(caminhao[servico.prefixo + "Data"]),
                caminhao[servico.prefixo + "Km"],
                formatarData(calculo.proxData),
                calculo.proxKm,
                situacoes[calculo.situacao]
            );
        });

        return linha;
    });

    // Ponto e vírgula e BOM para o Excel em português abrir com acentos certos
    const texto = [cabecalho, ...linhas]
        .map((linha) => linha.map(celulaCsv).join(";"))
        .join("\r\n");

    const arquivo = new Blob(["\ufeff" + texto], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");

    link.href = URL.createObjectURL(arquivo);
    link.download = `frota-${paraISO(hoje())}.csv`;
    link.click();

    setTimeout(function () {
        URL.revokeObjectURL(link.href);
    }, 1000);

    mostrarToast(`${listaDeCaminhoes.length} caminhão(ões) exportado(s).`, "success");
}

btnExportarEl.addEventListener("click", exportarCsv);


// Inicialização do sistema
iniciarSistema();

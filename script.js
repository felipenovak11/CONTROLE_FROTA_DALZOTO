import {
    observarLogin,
    entrar,
    sair,
    observarCaminhoes,
    salvarCaminhao,
    excluirCaminhao,
    excluirTodos,
    observarServicos,
    registrarServicoNoBanco,
    excluirRegistro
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

        // Cada serviço guarda: data e km da última vez + intervalos (km e meses).
        // Data e km podem ficar vazios (ainda sem registro).
        SERVICOS.forEach((servico) => {
            const p = servico.prefixo;

            this[p + "Data"] = dados[p + "Data"] || null;
            this[p + "Km"] = lerNumero(dados[p + "Km"]);
            this[p + "IntKm"] = lerNumero(dados[p + "IntKm"]) ?? servico.padraoKm;
            this[p + "IntMes"] = lerNumero(dados[p + "IntMes"]) ?? servico.padraoMes;

            // Data da próxima vez definida à mão (vazia = calcula pelo intervalo em meses)
            this[p + "ProxData"] = dados[p + "ProxData"] || null;

            // Km da próxima vez definido à mão (vazio = último km + intervalo em km)
            this[p + "ProxKm"] = lerNumero(dados[p + "ProxKm"]);
        });
    }

    // prefixo: "rev" (revisão) ou "oleo" (troca de óleo)
    // O próximo serviço vence pelo que chegar primeiro: data ou km
    calcularServico(prefixo) {
        // Sem registro (caminhão antigo, sem dados de pneus)
        if (!this[prefixo + "Data"]) {
            return null;
        }

        // A data definida à mão vale no lugar da calculada pelo intervalo em meses
        const proxData = this[prefixo + "ProxData"]
            ? lerData(this[prefixo + "ProxData"])
            : somarMeses(this[prefixo + "Data"], this[prefixo + "IntMes"]);
        // O km definido à mão vale no lugar do calculado pelo intervalo em km
        const proxKm = this[prefixo + "ProxKm"] ?? (this[prefixo + "Km"] + this[prefixo + "IntKm"]);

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

// Serviços acompanhados em cada caminhão (com os intervalos sugeridos).
// Para incluir outro serviço no futuro, basta acrescentar uma linha aqui.
const SERVICOS = [
    { prefixo: "rev", nome: "Revisão", padraoKm: 20000, padraoMes: 6 },
    { prefixo: "oleo", nome: "Troca de óleo", padraoKm: 10000, padraoMes: 6 },
    { prefixo: "filtroOleo", nome: "Troca do filtro de óleo", padraoKm: 10000, padraoMes: 6 },
    { prefixo: "filtroAr", nome: "Troca do filtro de ar", padraoKm: 30000, padraoMes: 12 },
    { prefixo: "filtroDiesel", nome: "Troca do filtro de diesel", padraoKm: 20000, padraoMes: 6 },
    { prefixo: "bateria", nome: "Troca de bateria", padraoKm: 150000, padraoMes: 24 },
    { prefixo: "pneuD", nome: "Troca de pneus dianteiros", padraoKm: 100000, padraoMes: 24 },
    { prefixo: "pneuT", nome: "Troca de pneus traseiros", padraoKm: 80000, padraoMes: 24 }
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

// Lista de serviços feitos (com valor, NF e observações)
const listaDeRegistros = [];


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

    // Quatro campos para cada serviço
    ...SERVICOS.flatMap((servico) => {
        const p = servico.prefixo;
        const nome = servico.nome.toLowerCase();

        return [
            { chave: p + "Data", id: p + "-data", tipo: "data", rotulo: `a data da última vez (${nome})`, opcional: true },
            { chave: p + "Km", id: p + "-km", tipo: "km", rotulo: `o km da última vez (${nome})`, opcional: true },
            { chave: p + "IntKm", id: p + "-int-km", tipo: "intervalo", rotulo: `o intervalo em km (${nome})` },
            { chave: p + "IntMes", id: p + "-int-mes", tipo: "intervalo", rotulo: `o intervalo em meses (${nome})` },
            { chave: p + "ProxData", id: p + "-prox", tipo: "dataLivre", rotulo: `a data da próxima vez (${nome})`, opcional: true },
            { chave: p + "ProxKm", id: p + "-prox-km", tipo: "km", rotulo: `o km da próxima vez (${nome})`, opcional: true }
        ];
    })
];

// Cria na tela os campos de cada serviço
function montarCamposDeServicos() {
    const area = document.getElementById("servicos-campos");

    const dica = document.createElement("p");
    dica.className = "dica";
    dica.textContent = "Para cada serviço, informe quando foi feito pela última vez. " +
        "Se ainda não há registro, deixe a data e o km em branco e registre depois em “Registrar serviço”.";
    area.appendChild(dica);

    SERVICOS.forEach((servico) => {
        const p = servico.prefixo;
        const fieldset = document.createElement("fieldset");
        const legenda = document.createElement("legend");

        fieldset.className = "grade";
        legenda.textContent = servico.nome;
        fieldset.appendChild(legenda);

        const campos = [
            { sufixo: "data", rotulo: "Última vez (data):", tipo: "date" },
            { sufixo: "km", rotulo: "Última vez (km):", tipo: "number", minimo: 0 },
            { sufixo: "int-km", rotulo: "Repetir a cada (km):", tipo: "number", minimo: 1, padrao: servico.padraoKm },
            { sufixo: "int-mes", rotulo: "Repetir a cada (meses):", tipo: "number", minimo: 1, padrao: servico.padraoMes },
            { sufixo: "prox", rotulo: "Próxima vez (data, opcional):", tipo: "date" },
            { sufixo: "prox-km", rotulo: "Próxima vez (km, opcional):", tipo: "number", minimo: 0 }
        ];

        campos.forEach((campo) => {
            const grupo = document.createElement("div");
            const rotulo = document.createElement("label");
            const input = document.createElement("input");

            grupo.className = "form-group";
            input.id = `${p}-${campo.sufixo}`;
            input.type = campo.tipo;
            rotulo.htmlFor = input.id;
            rotulo.textContent = campo.rotulo;

            if (campo.tipo === "number") {
                input.min = campo.minimo;
                input.step = 1;
                input.inputMode = "numeric";
            }

            if (campo.padrao) {
                // defaultValue faz o reset() do formulário voltar ao padrão
                input.defaultValue = String(campo.padrao);
                input.value = String(campo.padrao);
            }

            grupo.appendChild(rotulo);
            grupo.appendChild(input);
            fieldset.appendChild(grupo);
        });

        area.appendChild(fieldset);
    });
}

// Os campos precisam existir antes dos próximos passos (eventos e validação)
montarCamposDeServicos();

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
   MODAL PARA REGISTRAR UM SERVIÇO E O GASTO DELE
   ========================================================= */
const modalServicoEl = document.getElementById("modal-servico");
const modalServico = new bootstrap.Modal(modalServicoEl);
const servicoCaminhaoEl = document.getElementById("servico-caminhao");
const servicoTipoEl = document.getElementById("servico-tipo");
const servicoDataEl = document.getElementById("servico-data");
const servicoKmEl = document.getElementById("servico-km");
const servicoValorEl = document.getElementById("servico-valor");
const servicoNfEl = document.getElementById("servico-nf");
const servicoObsEl = document.getElementById("servico-obs");
const servicoProxEl = document.getElementById("servico-prox");
const servicoProxKmEl = document.getElementById("servico-prox-km");
const servicoRotuloEl = document.getElementById("servico-rotulo");
const servicoOkEl = document.getElementById("servico-ok");

// Opção para qualquer coisa fora da lista (só entra no controle de gastos)
const OUTRO = { prefixo: "outro", nome: "Outro serviço (descrever nas observações)" };

[...SERVICOS, OUTRO].forEach((servico) => {
    const opcao = document.createElement("option");
    opcao.value = servico.prefixo;
    opcao.textContent = servico.nome;
    servicoTipoEl.appendChild(opcao);
});

function formatarMoeda(valor) {
    return Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// Abre a janela. Com índice (botão da linha), já vem o caminhão marcado;
// sem índice (botão da seção de gastos), vem o caminhão do filtro, se houver.
function abrirModalServico(index) {
    if (listaDeCaminhoes.length === 0) {
        mostrarToast("Cadastre um caminhão antes de registrar um serviço.", "info");
        return;
    }

    const placaEscolhida = index !== undefined ? listaDeCaminhoes[index].placa : gastosCaminhaoEl.value;

    servicoCaminhaoEl.innerHTML = "";

    listaDeCaminhoes.forEach((c) => {
        servicoCaminhaoEl.appendChild(new Option(`${c.placa} - ${c.modelo}`, c.placa));
    });

    servicoCaminhaoEl.value = listaDeCaminhoes.some((c) => c.placa === placaEscolhida)
        ? placaEscolhida
        : listaDeCaminhoes[0].placa;

    servicoTipoEl.value = SERVICOS[0].prefixo;
    servicoDataEl.value = paraISO(hoje());
    servicoDataEl.max = paraISO(hoje());
    preencherKmDoServico();
    servicoValorEl.value = "";
    servicoNfEl.value = "";
    servicoObsEl.value = "";
    servicoProxEl.value = "";
    servicoProxKmEl.value = "";

    [servicoDataEl, servicoKmEl, servicoValorEl, servicoObsEl, servicoProxEl, servicoProxKmEl].forEach((el) => el.classList.remove("is-invalid"));

    atualizarAvisoDoServico();

    modalServico.show();
}

// O km sugerido é o km atual do caminhão escolhido
function preencherKmDoServico() {
    const caminhao = listaDeCaminhoes.find((c) => c.placa === servicoCaminhaoEl.value);

    servicoKmEl.value = caminhao ? caminhao.km : "";
}

// Mostra, antes de salvar, o que vai acontecer com o serviço do caminhão
function atualizarAvisoDoServico() {
    const caminhao = listaDeCaminhoes.find((c) => c.placa === servicoCaminhaoEl.value);
    const tipo = servicoTipoEl.value;
    const servico = SERVICOS.find((s) => s.prefixo === tipo);
    const data = servicoDataEl.value;

    // A próxima data só faz sentido para os serviços da lista, e nunca antes da data do serviço
    servicoProxEl.disabled = !servico;
    servicoProxKmEl.disabled = !servico;
    servicoProxEl.min = data || "";
    servicoProxKmEl.min = servicoKmEl.value || "0";

    if (!servico) {
        servicoProxEl.value = "";
        servicoProxKmEl.value = "";
    }

    if (!caminhao || !data) {
        servicoRotuloEl.textContent = "";
        return;
    }

    if (!servico) {
        servicoRotuloEl.textContent =
            "“Outro serviço” entra só no controle de gastos e não altera as datas do caminhão.";
        return;
    }

    const ultima = caminhao[tipo + "Data"];

    if (ultima && data < ultima) {
        servicoRotuloEl.textContent =
            `Atenção: este serviço já tem um registro mais recente (${formatarData(ultima)}). ` +
            "Este registro vai só para o histórico de gastos e não muda a próxima data. " +
            "Para corrigir a data do caminhão, use Editar.";
        return;
    }

    const kmFeito = Number(servicoKmEl.value);
    const proximaData = servicoProxEl.value
        ? formatarData(servicoProxEl.value)
        : somarMeses(data, caminhao[tipo + "IntMes"]).toLocaleDateString("pt-BR");
    const kmManual = servicoProxKmEl.value.trim() !== "" ? Number(servicoProxKmEl.value) : null;
    let proximoKm = "";

    if (kmManual !== null && Number.isInteger(kmManual)) {
        proximoKm = ` ou ${formatarKm(kmManual)}`;
    } else if (servicoKmEl.value.trim() !== "" && Number.isInteger(kmFeito)) {
        proximoKm = ` ou ${formatarKm(kmFeito + caminhao[tipo + "IntKm"])}`;
    }

    servicoRotuloEl.textContent =
        `Vai atualizar o caminhão: ${servico.nome.toLowerCase()}, próxima em ${proximaData}${proximoKm}.`;
}

servicoCaminhaoEl.addEventListener("change", function () {
    preencherKmDoServico();
    atualizarAvisoDoServico();
});

[servicoTipoEl, servicoDataEl, servicoKmEl, servicoProxEl, servicoProxKmEl].forEach((el) => {
    el.addEventListener("input", atualizarAvisoDoServico);
    el.addEventListener("change", atualizarAvisoDoServico);
});

servicoOkEl.addEventListener("click", async function () {
    const caminhao = listaDeCaminhoes.find((c) => c.placa === servicoCaminhaoEl.value);

    if (!caminhao) {
        modalServico.hide();
        return;
    }

    function avisar(campo, mensagem) {
        campo.classList.add("is-invalid");
        campo.focus();
        mostrarToast(mensagem, "warning");
    }

    [servicoDataEl, servicoKmEl, servicoValorEl, servicoObsEl, servicoProxEl, servicoProxKmEl].forEach((el) => el.classList.remove("is-invalid"));

    const tipo = servicoTipoEl.value;
    const data = servicoDataEl.value;
    const kmFeito = Number(servicoKmEl.value);
    const valor = servicoValorEl.value.trim() === "" ? 0 : Number(servicoValorEl.value);
    const obs = servicoObsEl.value.trim();

    if (!data || lerData(data) > hoje()) {
        avisar(servicoDataEl, "Informe uma data válida, que não seja no futuro.");
        return;
    }

    if (servicoKmEl.value.trim() === "" || !Number.isInteger(kmFeito) || kmFeito < 0) {
        avisar(servicoKmEl, "Informe o km como número inteiro, maior ou igual a zero.");
        return;
    }

    if (!(valor >= 0)) {
        avisar(servicoValorEl, "Informe um valor válido (zero ou mais).");
        return;
    }

    if (tipo === "outro" && !obs) {
        avisar(servicoObsEl, "Descreva o serviço nas observações.");
        return;
    }

    const servico = SERVICOS.find((s) => s.prefixo === tipo);
    const proxData = servicoProxEl.value;

    if (servico && proxData && proxData < data) {
        avisar(servicoProxEl, "A próxima data não pode ser antes da data do serviço.");
        return;
    }

    const proxKmTexto = servicoProxKmEl.value.trim();
    const proxKm = proxKmTexto === "" ? null : Number(proxKmTexto);

    if (servico && proxKm !== null && (!Number.isInteger(proxKm) || proxKm < kmFeito)) {
        avisar(servicoProxKmEl, "O próximo km deve ser um número inteiro, não menor que o km do serviço.");
        return;
    }

    const registro = {
        placa: caminhao.placa,
        tipo: tipo,
        tipoNome: servico ? servico.nome : "Outro",
        data: data,
        km: kmFeito,
        valor: Math.round(valor * 100) / 100,
        nf: servicoNfEl.value.trim(),
        obs: obs,
        criadoPor: usuarioEmailEl.textContent
    };

    // Atualiza o caminhão: km (se for maior) e a última vez do serviço (se for a mais recente)
    const novo = new Caminhao({ ...caminhao });
    let mudou = false;
    let atualizouServico = false;

    if (kmFeito > caminhao.km) {
        novo.km = kmFeito;
        mudou = true;
    }

    if (servico && (!caminhao[tipo + "Data"] || data >= caminhao[tipo + "Data"])) {
        novo[tipo + "Data"] = data;
        novo[tipo + "Km"] = kmFeito;
        novo[tipo + "ProxData"] = proxData || null;
        novo[tipo + "ProxKm"] = proxKm;
        mudou = true;
        atualizouServico = true;
    }

    modalServico.hide();

    try {
        await registrarServicoNoBanco(registro, mudou ? novo : null);

        const gasto = registro.valor > 0 ? ` (${formatarMoeda(registro.valor)})` : "";
        let aviso = "";

        if (servico && atualizouServico) {
            const proxima = proxData
                ? formatarData(proxData)
                : somarMeses(data, novo[tipo + "IntMes"]).toLocaleDateString("pt-BR");

            aviso = ` Próxima: ${proxima} ou ${formatarKm(proxKm !== null ? proxKm : kmFeito + novo[tipo + "IntKm"])}.`;
        } else if (servico) {
            aviso = " A data do caminhão não mudou, pois já existe um registro mais recente.";
        }

        mostrarToast(`${registro.tipoNome} registrada para ${caminhao.placa}${gasto}.${aviso}`, "success");
    } catch (erro) {
        falhaBanco(erro);
    }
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

// Funções que param de observar o banco (usadas ao sair)
let pararObservacao = null;
let pararObservacaoServicos = null;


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
    renderizarGastos();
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

        if (pararObservacaoServicos) {
            pararObservacaoServicos();
            pararObservacaoServicos = null;
        }

        if (!usuario) {
            listaDeCaminhoes.length = 0;
            listaDeRegistros.length = 0;
            sairDoModoEdicao();

            appEl.hidden = true;
            telaLoginEl.hidden = false;
            return;
        }

        telaLoginEl.hidden = true;
        appEl.hidden = false;
        usuarioEmailEl.textContent = usuario.email;

        pararObservacao = observarCaminhoes(aoReceberCaminhoes, falhaBanco);
        pararObservacaoServicos = observarServicos(aoReceberRegistros, falhaBanco);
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

    // Data e km da última vez andam juntos; o km não pode passar do km atual
    for (const servico of SERVICOS) {
        const p = servico.prefixo;
        const temData = dados[p + "Data"] !== "";
        const temKm = dados[p + "Km"] !== "";

        if (temData !== temKm) {
            const faltando = CAMPOS.find((c) => c.chave === p + (temData ? "Km" : "Data"));

            invalidarCampo(elementoDoCampo(faltando), `Informe também ${faltando.rotulo}, ou deixe os dois em branco.`);
            return null;
        }

        if (temKm && dados[p + "Km"] > dados.km) {
            const campoKm = CAMPOS.find((c) => c.chave === p + "Km");

            invalidarCampo(
                elementoDoCampo(campoKm),
                `O km da última vez (${servico.nome.toLowerCase()}) não pode ser maior que o km atual.`
            );
            return null;
        }

        const prox = dados[p + "ProxData"];

        if (prox) {
            const campoProx = CAMPOS.find((c) => c.chave === p + "ProxData");

            if (!temData) {
                invalidarCampo(elementoDoCampo(campoProx), "Informe a data e o km da última vez antes de definir a próxima data.");
                return null;
            }

            if (prox < dados[p + "Data"]) {
                invalidarCampo(elementoDoCampo(campoProx), "A próxima data não pode ser antes da última vez.");
                return null;
            }
        }

        const proxKm = dados[p + "ProxKm"];

        if (proxKm !== "") {
            const campoProxKm = CAMPOS.find((c) => c.chave === p + "ProxKm");

            if (!temKm) {
                invalidarCampo(elementoDoCampo(campoProxKm), "Informe a data e o km da última vez antes de definir o próximo km.");
                return null;
            }

            if (proxKm < dados[p + "Km"]) {
                invalidarCampo(elementoDoCampo(campoProxKm), "O próximo km não pode ser menor que o km da última vez.");
                return null;
            }
        }
    }

    // Aviso (não bloqueia): se o caminhão rodou mais que o dobro do intervalo desde a última vez,
    // o serviço já nasce vencido, o que costuma ser erro de digitação nos km
    const suspeitos = SERVICOS.filter((servico) => {
        const p = servico.prefixo;

        return dados[p + "Km"] !== "" && dados.km - dados[p + "Km"] > 2 * dados[p + "IntKm"];
    });

    if (suspeitos.length > 0) {
        const nomes = suspeitos.map((servico) => servico.nome.toLowerCase()).join(", ");

        mostrarToast(`Confira os km: o caminhão já rodou mais que o dobro do intervalo desde a última vez (${nomes}). Esses serviços vão aparecer como vencidos.`, "warning");
    }

    return dados;
}


// Valores padrão do formulário (intervalos comuns e datas de hoje)
function preencherPadroes() {
    SERVICOS.forEach((servico) => {
        document.getElementById(`${servico.prefixo}-int-km`).value = servico.padraoKm;
        document.getElementById(`${servico.prefixo}-int-mes`).value = servico.padraoMes;
    });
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
        mensagem: `Deseja remover o caminhão ${caminhao.placa} (${caminhao.modelo})? Esta ação não pode ser desfeita. Os gastos registrados desse caminhão continuam salvos.`,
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


// Bloco de um serviço: nome, selo de situação, próxima vez, prazos e última vez
function criarBlocoServico(caminhao, servico) {
    const bloco = document.createElement("div");
    const titulo = document.createElement("strong");
    const p = servico.prefixo;
    const calculo = caminhao.calcularServico(p);

    bloco.className = "servico-bloco";
    titulo.textContent = servico.nome;
    bloco.appendChild(titulo);

    if (!calculo) {
        bloco.appendChild(criarDetalhe("Sem registro. Use “Registrar serviço” ou Editar."));
        return bloco;
    }

    const estilos = {
        ok: ["success", "Em dia"],
        warn: ["warning", "Atenção"],
        bad: ["danger", "Vencida"]
    };

    const selo = document.createElement("span");
    selo.className = `badge text-bg-${estilos[calculo.situacao][0]} ms-2`;
    let textoSelo = estilos[calculo.situacao][1];

    if (calculo.situacao === "bad") {
        const porData = calculo.dias < 0;
        const porKm = calculo.kmRestante < 0;

        textoSelo = `Vencida por ${porData && porKm ? "data e km" : porData ? "data" : "km"}`;
    }

    selo.textContent = textoSelo;
    bloco.appendChild(selo);

    const definidaPorVoce = caminhao[p + "ProxData"] || caminhao[p + "ProxKm"] !== null ? " (definida por você)" : "";

    bloco.appendChild(criarDetalhe(`Próxima: ${formatarData(calculo.proxData)} ou ${formatarKm(calculo.proxKm)}${definidaPorVoce}`));

    let prazoDias;

    if (calculo.dias < 0) {
        prazoDias = `venceu há ${-calculo.dias} dia(s)`;
    } else if (calculo.dias === 0) {
        prazoDias = "vence hoje";
    } else {
        prazoDias = `faltam ${calculo.dias} dia(s)`;
    }

    const prazoKm = calculo.kmRestante < 0
        ? `passou ${formatarKm(-calculo.kmRestante)} do limite`
        : `faltam ${formatarKm(calculo.kmRestante)}`;

    const linhaData = criarDetalhe(`Por data: ${prazoDias}`);
    const linhaKm = criarDetalhe(`Por km: ${prazoKm}`);

    if (calculo.dias < 0) {
        linhaData.classList.add("vencido");
    }

    if (calculo.kmRestante < 0) {
        linhaKm.classList.add("vencido");
    }

    bloco.appendChild(linhaData);
    bloco.appendChild(linhaKm);
    bloco.appendChild(criarDetalhe(`Última: ${formatarData(caminhao[p + "Data"])} aos ${formatarKm(caminhao[p + "Km"])}`));

    return bloco;
}


// Célula "Serviços": vencidos e em atenção aparecem; o resto fica recolhido
function criarCelulaServicos(caminhao) {
    const celula = document.createElement("td");
    const grupos = { bad: [], warn: [], ok: [], sem: [] };

    celula.dataset.rotulo = "Serviços";
    celula.classList.add("celula-servicos");

    SERVICOS.forEach((servico) => {
        const calculo = caminhao.calcularServico(servico.prefixo);

        grupos[calculo ? calculo.situacao : "sem"].push(servico);
    });

    [...grupos.bad, ...grupos.warn].forEach((servico) => {
        celula.appendChild(criarBlocoServico(caminhao, servico));
    });

    const resto = [...grupos.ok, ...grupos.sem];

    if (resto.length > 0) {
        const detalhes = document.createElement("details");
        const resumo = document.createElement("summary");

        resumo.textContent = `${grupos.ok.length} em dia` +
            (grupos.sem.length > 0 ? `, ${grupos.sem.length} sem registro` : "") + " (ver)";
        detalhes.appendChild(resumo);

        resto.forEach((servico) => {
            detalhes.appendChild(criarBlocoServico(caminhao, servico));
        });

        celula.appendChild(detalhes);
    }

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

        celulaVazia.colSpan = 4;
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

        linha.appendChild(criarCelulaServicos(caminhao));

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


/* =========================================================
   CONTROLE DE GASTOS
   ========================================================= */
const gastosCaminhaoEl = document.getElementById("gastos-caminhao");
const gastosPeriodoEl = document.getElementById("gastos-periodo");
const gastosResumoEl = document.getElementById("gastos-resumo");
const gastosBodyEl = document.querySelector("#tabela-gastos tbody");
const btnExportarGastosEl = document.getElementById("btn-exportar-gastos");

// Chamada toda vez que o banco manda a lista de serviços atualizada
function aoReceberRegistros(lista) {
    listaDeRegistros.length = 0;

    lista.forEach((registro) => {
        listaDeRegistros.push(registro);
    });

    // Mais recentes primeiro
    listaDeRegistros.sort((a, b) => b.data.localeCompare(a.data) || (b.km - a.km));

    renderizarGastos();
}

// Início e fim do período escolhido (datas no formato aaaa-mm-dd)
function intervaloDoPeriodo(periodo) {
    const agora = hoje();
    const ano = agora.getFullYear();
    const mes = agora.getMonth();

    if (periodo === "mes") {
        return [paraISO(new Date(ano, mes, 1)), paraISO(new Date(ano, mes + 1, 0))];
    }

    if (periodo === "mes-passado") {
        return [paraISO(new Date(ano, mes - 1, 1)), paraISO(new Date(ano, mes, 0))];
    }

    if (periodo === "ano") {
        return [`${ano}-01-01`, `${ano}-12-31`];
    }

    return ["0000-01-01", "9999-12-31"];
}

function obterRegistrosFiltrados() {
    const placa = gastosCaminhaoEl.value;
    const [inicio, fim] = intervaloDoPeriodo(gastosPeriodoEl.value);

    return listaDeRegistros.filter((registro) => {
        return (!placa || registro.placa === placa) && registro.data >= inicio && registro.data <= fim;
    });
}

// Lista as placas no filtro (inclusive de caminhões removidos que ainda têm gastos)
function atualizarOpcoesDeCaminhao() {
    const escolhida = gastosCaminhaoEl.value;
    const placas = new Set([
        ...listaDeCaminhoes.map((c) => c.placa),
        ...listaDeRegistros.map((r) => r.placa)
    ]);

    gastosCaminhaoEl.innerHTML = "";
    gastosCaminhaoEl.appendChild(new Option("Todos os caminhões", ""));

    [...placas].sort().forEach((placa) => {
        gastosCaminhaoEl.appendChild(new Option(placa, placa));
    });

    gastosCaminhaoEl.value = placas.has(escolhida) ? escolhida : "";
}

function renderizarGastos() {
    atualizarOpcoesDeCaminhao();

    const registros = obterRegistrosFiltrados();
    const total = registros.reduce((soma, registro) => soma + Number(registro.valor || 0), 0);

    // Resumo: total e total por tipo de serviço
    gastosResumoEl.innerHTML = "";

    const totalEl = document.createElement("strong");
    totalEl.className = "gastos-total";
    totalEl.textContent = `Total: ${formatarMoeda(total)} em ${registros.length} registro(s)`;
    gastosResumoEl.appendChild(totalEl);

    const porServico = {};

    registros.forEach((registro) => {
        porServico[registro.tipoNome] = (porServico[registro.tipoNome] || 0) + Number(registro.valor || 0);
    });

    Object.entries(porServico)
        .sort((a, b) => b[1] - a[1])
        .forEach(([nome, valor]) => {
            const chip = document.createElement("span");
            chip.className = "chip";
            chip.textContent = `${nome}: ${formatarMoeda(valor)}`;
            gastosResumoEl.appendChild(chip);
        });

    // Tabela
    gastosBodyEl.innerHTML = "";

    if (registros.length === 0) {
        const linhaVazia = document.createElement("tr");
        const celulaVazia = document.createElement("td");

        celulaVazia.colSpan = 8;
        celulaVazia.classList.add("mensagem-vazia");
        celulaVazia.textContent = "Nenhum serviço registrado neste filtro. Use “Registrar serviço” em um caminhão.";

        linhaVazia.appendChild(celulaVazia);
        gastosBodyEl.appendChild(linhaVazia);
        return;
    }

    registros.forEach((registro) => {
        const linha = document.createElement("tr");

        linha.appendChild(criarCelula(formatarData(registro.data), "Data"));
        linha.appendChild(criarCelula(registro.placa, "Caminhão"));
        linha.appendChild(criarCelula(registro.tipoNome, "Serviço"));
        linha.appendChild(criarCelula(formatarKm(registro.km), "Km"));
        linha.appendChild(criarCelula(formatarMoeda(registro.valor), "Valor"));
        linha.appendChild(criarCelula(registro.nf || "-", "NF"));
        linha.appendChild(criarCelula(registro.obs || "-", "Observações"));

        const celulaAcao = document.createElement("td");

        celulaAcao.appendChild(criarBotaoAcao("Excluir", "btn-remover",
            `Excluir o registro de ${registro.tipoNome} de ${registro.placa}`,
            function () {
                pedirConfirmacao({
                    titulo: "Excluir registro",
                    mensagem: `Excluir o registro "${registro.tipoNome}" de ${registro.placa} em ${formatarData(registro.data)}? ` +
                        "As datas de próxima vez do caminhão não mudam.",
                    textoBotao: "Excluir",
                    aoConfirmar: async function () {
                        try {
                            await excluirRegistro(registro.id);
                            mostrarToast("Registro excluído.", "danger");
                        } catch (erro) {
                            falhaBanco(erro);
                        }
                    }
                });
            }));

        linha.appendChild(celulaAcao);
        gastosBodyEl.appendChild(linha);
    });
}

gastosCaminhaoEl.addEventListener("change", renderizarGastos);
gastosPeriodoEl.addEventListener("change", renderizarGastos);


// Exporta os gastos que estão na tela (respeita os filtros)
function exportarGastosCsv() {
    const registros = obterRegistrosFiltrados();

    if (registros.length === 0) {
        mostrarToast("Não há gastos para exportar neste filtro.", "info");
        return;
    }

    const total = registros.reduce((soma, registro) => soma + Number(registro.valor || 0), 0);
    const dinheiro = (valor) => Number(valor || 0).toFixed(2).replace(".", ",");

    const cabecalho = ["Data", "Placa", "Serviço", "Km", "Valor (R$)", "NF", "Observações", "Registrado por"];
    const linhas = registros.map((registro) => [
        formatarData(registro.data),
        registro.placa,
        registro.tipoNome,
        registro.km,
        dinheiro(registro.valor),
        registro.nf || "",
        registro.obs || "",
        registro.criadoPor || ""
    ]);

    linhas.push(["", "", "TOTAL", "", dinheiro(total), "", "", ""]);

    const texto = [cabecalho, ...linhas]
        .map((linha) => linha.map(celulaCsv).join(";"))
        .join("\r\n");

    const arquivo = new Blob(["\ufeff" + texto], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");

    link.href = URL.createObjectURL(arquivo);
    link.download = `gastos-${paraISO(hoje())}.csv`;
    link.click();

    setTimeout(function () {
        URL.revokeObjectURL(link.href);
    }, 1000);

    mostrarToast(`${registros.length} registro(s) exportado(s).`, "success");
}

btnExportarGastosEl.addEventListener("click", exportarGastosCsv);

// Botão da seção de gastos: registrar um serviço sem passar pela linha do caminhão
document.getElementById("btn-novo-servico").addEventListener("click", function () {
    abrirModalServico();
});


// Inicialização do sistema
iniciarSistema();

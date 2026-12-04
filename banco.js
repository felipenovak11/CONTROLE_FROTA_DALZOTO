/* =========================================================
   BANCO DE DADOS (FIREBASE)
   Login: Firebase Authentication (e-mail e senha)
   Dados: Firestore, coleção "caminhoes" (o ID de cada documento é a placa)
   ========================================================= */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
    getAuth,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
    getFirestore,
    collection,
    doc,
    setDoc,
    deleteDoc,
    onSnapshot,
    writeBatch,
    query,
    where,
    getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const colecao = collection(db, "caminhoes");
const colecaoServicos = collection(db, "servicos");


// Avisa quando a pessoa entra ou sai (recebe o usuário ou null)
export function observarLogin(aoMudar) {
    return onAuthStateChanged(auth, aoMudar);
}

export function entrar(email, senha) {
    return signInWithEmailAndPassword(auth, email, senha);
}

export function sair() {
    return signOut(auth);
}


// Recebe a lista inteira de caminhões sempre que algo muda no banco
// (inclusive quando outra pessoa altera). Retorna a função para parar de observar.
export function observarCaminhoes(aoReceber, aoFalhar) {
    return onSnapshot(
        colecao,
        (resultado) => aoReceber(resultado.docs.map((d) => d.data())),
        aoFalhar
    );
}


// Cria ou atualiza. Se a placa mudou na edição, apaga o documento antigo.
export async function salvarCaminhao(caminhao, placaAntiga = null) {
    // Remove valores que o Firestore não aceita (undefined, NaN)
    const dados = JSON.parse(JSON.stringify(caminhao));

    if (placaAntiga && placaAntiga !== caminhao.placa) {
        const lote = writeBatch(db);

        lote.delete(doc(colecao, placaAntiga));
        lote.set(doc(colecao, caminhao.placa), dados);

        // Os gastos do caminhão acompanham a nova placa
        const registros = await getDocs(query(colecaoServicos, where("placa", "==", placaAntiga)));
        registros.forEach((d) => lote.update(d.ref, { placa: caminhao.placa }));

        await lote.commit();
        return;
    }

    await setDoc(doc(colecao, caminhao.placa), dados);
}

export function excluirCaminhao(placa) {
    return deleteDoc(doc(colecao, placa));
}

// Apaga vários de uma vez (cada lote aceita até 500 operações)
export async function excluirTodos(placas) {
    for (let i = 0; i < placas.length; i += 400) {
        const lote = writeBatch(db);

        placas.slice(i, i + 400).forEach((placa) => {
            lote.delete(doc(colecao, placa));
        });

        await lote.commit();
    }
}


/* ---------- Serviços feitos e gastos (coleção "servicos") ---------- */

// Recebe todos os registros de serviço sempre que algo muda
export function observarServicos(aoReceber, aoFalhar) {
    return onSnapshot(
        colecaoServicos,
        (resultado) => aoReceber(resultado.docs.map((d) => ({ ...d.data(), id: d.id }))),
        aoFalhar
    );
}

// Grava o registro do serviço e, se precisar, atualiza o caminhão na mesma operação
export async function registrarServicoNoBanco(registro, caminhaoAtualizado = null) {
    const lote = writeBatch(db);

    lote.set(doc(colecaoServicos), JSON.parse(JSON.stringify(registro)));

    if (caminhaoAtualizado) {
        lote.set(doc(colecao, caminhaoAtualizado.placa), JSON.parse(JSON.stringify(caminhaoAtualizado)));
    }

    await lote.commit();
}

export function excluirRegistro(id) {
    return deleteDoc(doc(colecaoServicos, id));
}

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
    writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const colecao = collection(db, "caminhoes");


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

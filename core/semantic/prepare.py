"""Export a compact derivative of minishlab/potion-multilingual-128M.

Usage: python core/semantic/prepare.py /path/to/model.safetensors /path/to/tokenizer.json
Inputs are pinned. This program never opens an evaluation corpus.
"""
import argparse
import base64
import hashlib
import json
import math
import re
import struct
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
REVISION = "73908c3438cf03b6a01bcb9611d62b23d0726f08"
WEIGHT_HASH = "14b5eb39cb4ce5666da8ad1f3dc6be4346e9b2d601c073302fa0a31bf7943397"
TOKENIZER_HASH = "19f1909063da3cfe3bd83a782381f040dccea475f4816de11116444a73e1b6a1"
DIM = 48
ALPHABET = "a-záéíóúüñ"
LATIN = re.compile(f"▁?[{ALPHABET}]+")
# General operational vocabulary selected before evaluation, with no benchmark input.
BASE_TERMS = """
hecho hecho factual pregunta dato valor cantidad número símbolo hora fecha capital ubicación significa significado nombre denomina identifica define indica describe aclara consiste es son sirve sirven dónde quién cuándo cuál cuáles dime menciona definición concepto abreviatura glosario unidad medida normativa protocolo estándar equipos documentos energía señal red fibra espectro cable idioma lectura información explicación básico básica breve sencilla sencillo
redactar redacta redacte redacción escribir escribe escriba escribirme producir produce componer compone composición inventar inventa invención imaginar imagina relato novela narración microcuento cuento fábula poema poesía creación crear crea creación creativa creativo creativo redactarme desarrollar generar genera generación elaborar elabora preparar prepara elaborar producir diseñar guion carta correo mensaje invitación aviso anuncio memorando minuta reseña acta folleto viñetas esquema tabla lista párrafo texto resumen resume sintetizar sintetiza síntesis traducir traduce traducción adaptar adapta adaptación reescribe reformula reescribir transcribe boletín agenda presentación ficción lenguaje audiencia tono formal amable didáctico persuasivo narrativo diálogo personajes
razonar razona resolver resuelve resolución comparar compara comparación contrastar contrasta contraste elegir elige elección justificar justifica justificación demostrar demuestra prueba diagnosticar diagnostica diagnóstico analizar analiza análisis calcular calcula cálculo estimar estima estimación cuantificar cuantifica evaluar evalúa evaluación argumentar argumenta recomendar recomienda recomendación decidir decide decisión decidirías recomendarías desarrollar planear planificar diseñar diseña dimensionar dimensiona optimizar optimiza optimización auditar comprobar verificar verificarías priorizar prioriza prioridades deducir deduce investigar investiga investigación simular simula simulación inferir inferencia alternativas disyuntiva hipótesis restricciones escenario criterio supuestos causa raíz resultado cifras sensibilidad riesgo mitigación diferencia pronóstico arquitectura ventajas desventajas comparar balance compromiso costos tarifas precio disponibilidad ahorro operatividad tráfico cola fallo falla caída incidencia síntomas simulación demanda dependencia enlace pérdida potencia margen magnitud inversión inversión latencia redundancia throughput jitter
what why when who how which where define indicate explain describe identify unit meaning abbreviation definition fact short answer give name location capital number date symbol translate write draft create compose story original letter message email summarize rephrase rewrite transform design decide justify calculate quantify estimate compare contrast reason infer alternative tradeoffs assess evaluate diagnose diagnosis evidence constraint uncertainty origin compose invention creative copy synthesis generate analyze
"""

def checked(path, digest):
    with path.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != digest:
            raise ValueError(f"Unexpected checksum for {path.name}")

def choose_vocab(vocab):
    ids = {piece: i for i, (piece, _) in enumerate(vocab)}
    selected = set()
    for prefix, quota in [(True, 4200), (False, 1900)]:
        eligible = (i for i, (p, _) in enumerate(vocab)
                    if p.startswith("▁") == prefix and LATIN.fullmatch(p))
        for i, idx in enumerate(eligible):
            if i == quota: break
            selected.add(idx)
    prototype_text = (HERE / "prototypes.mjs").read_text()
    words = set(re.findall(f"[{ALPHABET}]+", (BASE_TERMS + prototype_text).lower()))
    for word in words:
        # Keep whole words and pieces of training vocabulary; accent marks are significant.
        if "▁"+word in ids:
            selected.add(ids["▁"+word])
        for start in range(len(word)):
            for end in range(start + 2, len(word)+1):
                form = ("▁" if start == 0 else "") + word[start:end]
                if form in ids:
                    selected.add(ids[form])
    return sorted(selected)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("weights",type=Path)
    parser.add_argument("tokenizer",type=Path)
    args = parser.parse_args()
    checked(args.weights,WEIGHT_HASH)
    checked(args.tokenizer,TOKENIZER_HASH)
    vocab = json.loads(args.tokenizer.read_text())["model"]["vocab"]
    with args.weights.open("rb") as file:
        header_size, = struct.unpack("<Q",file.read(8))
        meta = json.loads(file.read(header_size))["embeddings"]
    if meta["dtype"] != "F32" or meta["shape"] != [len(vocab),256] or meta["data_offsets"][0] != 0:
        raise ValueError("Unsupported tensor structure")
    selected = choose_vocab(vocab)
    weights = np.memmap(args.weights,mode="r",dtype="<f4",offset=8+header_size,shape=tuple(meta["shape"]))
    rows = weights[selected].astype("float64")
    # SVD without centering, learned only from retained dictionary rows.
    _, eig = np.linalg.eigh(rows.T @ rows)
    basis = eig[:,-DIM:][:,::-1]
    maxima = np.argmax(np.abs(basis),axis=0)
    basis *= np.sign(basis[maxima,np.arange(DIM)])
    reduced = rows @ basis
    # Store the direction in int8 and token magnitudes in uint8 with logarithmic companding.
    peaks = np.maximum(np.max(np.abs(reduced),axis=1),1e-12)
    directions = np.rint(127 * reduced / peaks[:,None]).clip(-127,127).astype(np.int8)
    peak_logs = np.log(peaks)
    low, high = float(peak_logs.min()), float(peak_logs.max())
    scales = np.rint(255 * (peak_logs - low)/(high-low)).astype("uint8")
    # Unigram costs in tenths of a nat. Viterbi tokenization stays bounded and deterministic.
    unigram = np.array([min(255,max(0,int(round(-10*vocab[i][1])))) for i in selected],dtype=np.uint8)
    encode = lambda a: base64.b64encode(a.tobytes()).decode("ascii")
    lines = ["// Generated by prepare.py. Source weights and distribution terms are in NOTICE.md.",
             f"export const POTION_DIMENSIONS = {DIM};",
             "export const POTION_VOCAB = " + json.dumps(" ".join(vocab[i][0].replace("▁","^") for i in selected),ensure_ascii=False) + ";",
             f"export const POTION_PEAK_LOG_MIN = {low!r};",f"export const POTION_PEAK_LOG_MAX = {high!r};",
             "export const POTION_UNIGRAM = " + json.dumps(encode(unigram)) + ";",
             "export const POTION_SCALES = " + json.dumps(encode(scales)) + ";",
             "export const POTION_DIRECTIONS = " + json.dumps(encode(directions)) + ";"]
    target=HERE/"weights.mjs"
    target.write_text("\n".join(lines)+"\n")
    print(f"{len(selected)} tokens, {DIM} dimensions, {target.stat().st_size} bytes")
if __name__ == "__main__":
    main()

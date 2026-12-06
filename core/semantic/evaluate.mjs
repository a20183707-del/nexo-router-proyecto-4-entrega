import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { CORPUS } from "../benchmark.mjs";
import { HOLDOUT } from "../holdout.mjs";
import { classify } from "../engine-v3.mjs";
import { summarize, TIERS } from "../../scripts/compare-versions.mjs";

const classifiers = ["rules","hybrid","semantic"];
const hash = content => createHash("sha256").update(content).digest("hex");

function evaluate(name, corpus, expectedHash) {
  const sha256 = hash(JSON.stringify(corpus));
  if (sha256 !== expectedHash) throw new Error("El corpus histórico cambió: " + name);
  const cases = corpus.map(({id,prompt,expectedTier}) => {
    const row = {id,prompt,expectedTier};
    for (const classifier of classifiers) {
      const decision = classify(prompt,"adaptive",{classifier});
      row[classifier] = decision.tier;
      if (classifier === "semantic") row.semanticEvidence = decision.semanticEvidence;
    }
    return row;
  });
  return {
    name, count: cases.length, sha256, metrics:Object.fromEntries(classifiers.map(key => [key,summarize(cases,key)])),
    applied:cases.filter(row => row.semanticEvidence.applied).length,
    changedVersusRules:cases.filter(row => row.semantic !== row.rules).length,
    cases,
  };
}

const files = ["engine.mjs","semantic/router.mjs","semantic/weights.mjs","semantic/prototypes.mjs"];
const evaluatedEngine = Object.fromEntries(await Promise.all(files.map(async name => [name,
  hash(await readFile(new URL("../"+(name === "engine.mjs" ? "engine-v3.mjs" : name),import.meta.url)))])));
const report = {
  version:"Nexo V3", scope:"Dos bancos previamente conocidos desde V2. Etiquetas académicas. Reglas y pesos congelados antes de esta evaluación comparativa, sin incorporar aciertos ni fallos para ajustar la opción semántica. Las mediciones corresponden a enrutamiento y no evalúan generación.",
  tiers:TIERS,confusion:"Filas: referencia. Columnas: nivel elegido. Orden: economy, standard, premium.",
  strategy:"adaptive",evaluatedEngine,
  datasets:[
    evaluate("Regresión histórica V1",CORPUS,"0641761538ca66c65c71f9e6ac88e0fe15ffbf6ba64baa4b5e1d697fecf8b960"),
    evaluate("Banco adicional V2, conocido para V3",HOLDOUT,"76add08d327e7189fa0daadf06f239638dd8977d09d4b9ae67327df2fbbb7e64"),
  ]
};
process.stdout.write(JSON.stringify(report,null,2)+"\n");

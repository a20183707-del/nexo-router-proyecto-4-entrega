# Nexo Router · Proyecto 4

Router que elige entre tres niveles de modelo para consultas de soporte de telecomunicaciones. La demostración permite probar las rutas desde el navegador. El anexo documenta las consultas reales ejecutadas en AWS y la prueba de precalentamiento pendiente por cuota.

- [Laboratorio y modo Demostración](https://nexo-router-lab.renzo-1234.chatgpt.site/#laboratorio)
- [Probar la selección de modelo](https://nexo-router-lab.renzo-1234.chatgpt.site/#laboratorio/seleccion)
- [Descargar el entregable](./entrega/Nexo-Proyecto-4-Entregable.zip)
- [Manual de usuario](./entrega/01-Manual-de-usuario.docx) y [Manual de instalación](./entrega/02-Manual-de-instalacion.docx)
- [Evidencia de AWS](./entrega/Evidencia/Nexo-Proyecto-4-AWS.md) y [diagrama de bloques](./entrega/04-Diagrama-de-bloques.md)

## Documentación del código fuente

# Nexo Router V4.1

El proyecto 4 de BSG Institute pide construir un router que reserve los modelos de mayor costo para las consultas que los necesitan. Nexo recibe preguntas y tareas de una mesa de ayuda de telecomunicaciones, selecciona el nivel económico, intermedio o premium, y registra el modelo, la respuesta, los tokens y la latencia cuando hay inferencia. Para calcular el ahorro exigido por el curso, la línea base de esta entrega consiste en procesar todas las consultas con el modelo premium.

[Abrir el laboratorio](https://nexo-router-lab.renzo-1234.chatgpt.site) · [Descargar el código y los entregables V4.1 en ZIP](https://nexo-router-lab.renzo-1234.chatgpt.site/files/nexo-router-v4.1.zip) · [Enunciado oficial del proyecto](https://github.com/arojaspa76/repo-diseno-infraestructura-escalable/blob/main/projects/Proyecto4_Cost_Optimized_LLM_Router.md)

## Probar los tres niveles del router

Abre **Selección de modelo** y pulsa los tres ejemplos. Cada uno calcula la ruta en el navegador con el clasificador calibrado. Puedes editar el texto y volver a pulsar **Seleccionar nivel de modelo**. [Abrir los tres ejemplos](https://nexo-router-lab.renzo-1234.chatgpt.site/#laboratorio/seleccion)

| Ejemplo | Qué pide | Nivel recomendado |
|---|---|---|
| Definir DNS | El significado de una sigla. | Económico |
| Redactar un aviso | Un aviso de mantenimiento de dos frases para clientes. | Intermedio |
| Comparar enlaces | Evaluar fibra y radio para dos sedes con restricciones de latencia y presupuesto, y justificar una decisión. | Premium |

Continúa en **Experimentos** para comparar el costo y la calidad de enviar esas clases de tareas a modelos diferentes frente a enviarlas siempre a premium. Esta sección muestra el ensayo de doce consultas por estrategia y sus generaciones reales. [Ver el ensayo FinOps V4](https://nexo-router-lab.renzo-1234.chatgpt.site/#experimentos)

Para generar una respuesta, abre la consulta en **Laboratorio** y elige el motor disponible. En **Observabilidad** se puede revisar el modelo, la latencia y el costo disponible. Como prueba adicional, en modo automático escribe «Escribe solamente el resultado en cifras: 7 más 4». El cálculo exacto devuelve **11** con cero llamadas a modelos. [Aritmética exacta y caché](docs/validacion-aritmetica-v4.md) · [Método del clasificador predeterminado](core/balanced/protocolo.md) · [Inferencia en CPU](docs/inferencia-cpu.md) · [WebGPU](docs/inferencia-navegador.md)

## Comparar un lote propio y revisar su informe

En **Lotes** puedes importar hasta 100 consultas en CSV UTF-8 y comparar la ruta adaptativa con premium fijo en tu navegador. El archivo admite las columnas `id,consulta,nivel,referencia`. El nivel esperado y la referencia son opcionales. Para obtener respuestas y tokens, selecciona entre 1 y 12 consultas y un proveedor disponible. El ejecutor alterna el orden de las dos estrategias entre consultas. El modo gestionado requiere confirmar un presupuesto antes del despacho. [Abrir Lotes](https://nexo-router-lab.renzo-1234.chatgpt.site/#lotes)

En **Abrir un informe real**, elige **Abrir ejemplo medido** o selecciona un JSON exportado por otro equipo. El visor procesa hasta 8 MiB localmente, incluso sin proveedor configurado. Revisa las dos estrategias de cada caso, los identificadores de solicitud, los tokens, las tarifas y las reservas. Recalcula la precisión de ruta con los niveles esperados, ROUGE-L con las referencias y el ahorro con los pares que tienen costos para ambos brazos. El origen, los modelos y las mediciones son declaraciones del archivo. La revisión verifica su coherencia interna. La autoría y la facturación requieren evidencia independiente.

El ejemplo V4.1 contiene seis generaciones Ollama en tres pares. Los tokens observados y el catálogo aplicado arrojan USD 0,0032845 para la política adaptativa y USD 0,006672 para premium fijo, un ahorro proyectado de **50,77 %** en esas tres consultas. El ensayo FinOps de doce consultas que usa el curso se documenta en la sección siguiente. [Informe de tres pares](docs/evidencia/lote-usuario-v41.json)

Para revisarlo sin conexión, extrae el ZIP V4.1, abre la carpeta que contiene `package.json` y ejecuta con Node.js 22 o posterior:

```sh
node scripts/review-batch.mjs docs/evidencia/lote-usuario-v41.json
```

Puedes sustituir la ruta por la de tu informe. El comando imprime el origen declarado y las métricas recalculadas, y devuelve un código de salida distinto de cero si rechaza el archivo.

## Ahorro de V4 frente a premium fijo

El comparador procesa las mismas doce consultas con las dos políticas: el router V4 elige el modelo en el primer brazo y premium fijo envía cada consulta al modelo de mayor nivel en el segundo. Se contabiliza la entrada y la salida que produjo realmente cada ejecución en Ollama. Para cada brazo se suman los importes proyectados con el catálogo de referencia. El KPI de ahorro es 100 × (1 − costo del router V4 / costo de premium fijo). El costo por mil se calcula sobre las doce solicitudes de cada brazo.

| Doce consultas por estrategia | Router V4 adaptativo | Premium fijo |
|---|---:|---:|
| Nivel correcto según la etiqueta previa | 11/12 | 4/12 |
| Comprobaciones de contenido satisfechas | 15/27 | 16/27 |
| ROUGE-L F1 medio | 21,39 % | 53,27 % |
| Latencia media local | 2,241 s | 3,190 s |
| Costo proyectado de las doce solicitudes | USD 0,00697925 | USD 0,00758800 |
| Costo proyectado por mil solicitudes | USD 0,58160 | USD 0,63233 |

**Ahorro modelado de V4 frente a premium fijo: 8,02 %.** Hubo 24 generaciones reales en Ollama. El router ahorró USD 0,00060875 proyectados en las doce solicitudes, satisfizo un control de contenido menos y obtuvo menor coincidencia léxica con las referencias. El *Routing Efficiency Score* académico fue 14,75/100. Estos valores combinan tokens locales medidos con tarifas de referencia; el gasto facturado queda pendiente de la ejecución en GCP. [Informe del ensayo](docs/finops-premium-v4.md) · [Respuestas, tokens y mediciones](docs/evidencia/finops-premium-v4.json)

## Cómo se selecciona el modelo

El clasificador determina el nivel mínimo adecuado para la tarea. En inferencia gestionada, el selector cotiza los tres modelos usando la entrada estimada, el máximo de salida aplicable a cada uno y las tarifas del catálogo. Con estrategia adaptativa elige la cotización más baja entre los niveles que alcanzan la capacidad mínima. Una estrategia fija conserva el nivel solicitado. Cuando tarifas y límites de salida crecen por nivel, suele resultar elegido el primer nivel admisible. La API solicita después el conteo de entrada al modelo seleccionado, recalcula el máximo y aplica el tope de USD 0,05 antes de generar. La traza permite revisar la diferencia entre la capacidad requerida y el candidato elegido. La latencia se mide en los experimentos; la decisión monetaria no usa un pronóstico de latencia ni garantiza un SLA. Las pruebas ciegas y las generaciones locales con Ollama evalúan la clasificación, mientras que la selección del proveedor gestionado requiere aceptación en GCP. [Política calibrada](core/balanced/protocolo.md) · [Costos y límites](docs/informe-finops.md)

## Robustez de la selección y calidad de respuesta

| Qué se midió | Semántico V3 | Calibrado V4 |
|---|---:|---:|
| Nivel correcto en 75 consultas ciegas, 25 por nivel | 36/75 | 54/75 |
| Consultas premium enviadas a económico en ese banco | 19/25 | 4/25 |
| Nivel correcto en 12 consultas distintas con generación Ollama | 10/12 | 11/12 |
| Comprobaciones de contenido satisfechas en esas 12 respuestas | 10/27 | 15/27 |
| USD proyectados por mil consultas en el ensayo Ollama | 0,53221 | 0,58160 |

V4 falló 21 rutas del banco ciego. Acertó **0 de 5** extracciones largas y **1 de 8** razonamientos breves. Las etiquetas se fijaron antes del ensayo con asistencia de IA y siguen pendientes de revisión humana independiente. [Resultados, matriz de confusión y desglose de errores](docs/evaluacion-ciega-v4.md)

El ensayo que compara clasificadores completó otras **24 generaciones reales**, una por consulta y política. Al pasar del clasificador V3 al V4, el costo modelado subió **9,28 %** al aplicar tarifas de referencia a los tokens observados. El **47,13 % de ahorro hipotético** corresponde a otro experimento: seis consultas de V3 compararon el enrutamiento adaptativo con enviar todo a premium. La factura de un proveedor gestionado requiere una medición propia. [Ensayo pareado V4](docs/experimento-politicas-v4.md) · [Ensayo histórico V3](docs/experimento-paralelo.md)

## Ejecutar y reproducir

Con Node.js 22 o posterior, desde la carpeta del proyecto:

```sh
node scripts/build.mjs
node --test tests/*.test.mjs
PORT=8080 node server/node.mjs
```

Abre `http://localhost:8080`. Desde otra terminal se pueden reproducir la evaluación y la prueba HTTP:

```sh
node scripts/eval-ciego-v4.mjs
node scripts/load.mjs --url http://127.0.0.1:8080 --concurrency 3
node infra/smoke.mjs http://127.0.0.1:8080
```

`POST /api/ask` usa el modo automático. `POST /api/route` conserva la interfaz de demostración y los modos explícitos. Para repetir generaciones con backend local, configura los tres modelos según la [guía Ollama](docs/ollama.md).

## Contenedor y aceptación en Google Cloud

La imagen OCI V4 produjo el mismo digest en dos construcciones. Sirvió tres rutas HTTP bajo UID 1000. Trivy identificó 20 paquetes y reportó cero coincidencias de vulnerabilidades conocidas en ese inventario. [Imagen y escaneo](docs/contenedor-v4.md). El procedimiento del ensayo unificado prepara Cloud Run privado, Vertex AI, las seis solicitudes de aceptación y sus registros. **La aceptación en GCP está pendiente.** No se dispone de una revisión de Cloud Run autenticada que demuestre inferencia con Vertex, exportación de sus seis trazas ni autoescalado horizontal observado. El plan puede inspeccionarse localmente con `bash infra/ensayo-completo.sh --plan`. En **Entregables → Verificar mi ensayo de Google Cloud** se pueden abrir los archivos de aceptación y logs para comprobar su coherencia.

[Expediente del contenedor V4](docs/contenedor-v4.md) · [Registro OCI V4](docs/evidencia/contenedor-oci-v4.json) · [Ensayo unificado GCP](docs/ensayo-gcp-v4.md) · [Visor de evidencia GCP](docs/visor-gcp-v4.md)

## Entrega académica

| Material | Contenido |
|---|---|
| [Informe del proyecto en Word](docs/informe-proyecto.docx) | Diseño del router, diagrama, resultados y límites. |
| [Informe FinOps en Word](docs/informe-finops.docx) | Costos por nivel, líneas base, proyección e índice de eficiencia. |
| [Guía de usuario en Word](docs/guia-usuario.docx) | Consultas, selección de modelo, lectura de resultados y ensayos. |
| [Guía de administración en Word](docs/guia-administrador.docx) | Configuración, despliegue, reproducción y observabilidad. |
| [Matriz de los 12 componentes](docs/matriz-entregables.md) | Requisito del curso, evidencia disponible y aceptación pendiente. |
| [Guion de defensa](docs/guion-defensa.md) | Recorrido para presentar el proyecto. |

[Auditoría histórica V1](docs/auditoria-v1.md) · [Evaluación de V2](docs/evaluacion-v2.md) · [Evaluación histórica de V3](docs/evaluacion-ciega-v3.md)

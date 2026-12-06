# ¿Cuánto ahorra V4 frente a enviar todo a premium?

El ensayo vuelve a generar las respuestas de doce consultas con dos estrategias. La adaptativa usa el clasificador `balanced` para elegir entre SmolLM2 135M, Qwen2.5 0.5B y Qwen2.5 1.5B. La fija envía las mismas consultas a Qwen2.5 1.5B. El objetivo es cuantificar el cambio de costo proyectado y comprobar qué ocurre con la calidad de las respuestas y los tiempos de servicio.

## Resultado de las 24 generaciones

La política adaptativa redujo **8,02 %** el costo modelado y atendió las consultas en **2,241 s** de media, frente a **3,190 s** de premium fijo. Usó modelos de menor costo en nueve de las doce consultas y acertó el nivel esperado en once. El brazo premium cumplió un control de contenido adicional y obtuvo mayor coincidencia con las referencias.

| Indicador | V4 adaptativa | Premium fijo |
| --- | ---: | ---: |
| Solicitudes / generaciones reales | 12 / 12 | 12 / 12 |
| Distribución económica / intermedia / premium | 4 / 5 / 3 | 0 / 0 / 12 |
| Acierto del nivel esperado | 11/12 (91,67 %) | 4/12 (33,33 %) |
| Controles de contenido cumplidos | 15/27 (55,56 %) | 16/27 (59,26 %) |
| ROUGE-L F1 medio | 21,39 % | 53,27 % |
| Tokens de entrada / salida medidos | 912 / 676 | 878 / 486 |
| Importe modelado de las 12 consultas | USD 0,00697925 | USD 0,00758800 |
| Importe proyectado para 1 000 consultas | USD 0,58160 | USD 0,63233 |
| Índice RES (0–100) | 14,75 | 0,00 |
| Latencia media extremo a extremo | 2,241 s | 3,190 s |
| Rendimiento secuencial efectivo | 0,446 consultas/s | 0,313 consultas/s |

La diferencia fue de **USD 0,00060875** para los doce casos y de **USD 0,05073** por mil. El acierto de ruta mejoró 58,33 puntos porcentuales. La proporción de controles cumplidos cayó 3,70 puntos y ROUGE-L cayó 31,88 puntos. La política adaptativa generó 190 tokens de salida adicionales, que compensaron parte de la ventaja de seleccionar modelos más económicos. Nueve pares cambiaron de modelo. En los otros tres pares, las dos generaciones independientes produjeron el mismo texto.

| Tipo de consulta | Casos | Latencia media adaptativa | Latencia media premium |
| --- | ---: | ---: | ---: |
| Simple | 4 | 1,114 s | 2,563 s |
| Generación | 4 | 1,373 s | 2,164 s |
| Razonamiento | 4 | 4,237 s | 4,843 s |

En P01, el modelo premium respondió al puerto HTTPS con el formato exigido. El económico falló ese control. En P05, la reformulación con el modelo intermedio conservó los tres elementos pedidos. El premium conservó uno. En P12, ambos agotaron el presupuesto de generación y fallaron los tres controles. Cinco respuestas adaptativas y cuatro premium alcanzaron el límite de salida. El protocolo completo tardó 66,07 s para sus 24 respuestas, equivalentes a 0,363 consultas/s incluyendo operaciones de control.

## Diseño y medición

El prerregistro del 25 de noviembre de 2026 a las 03:02:13 UTC fija los dos brazos y sus métricas. Se reutilizó el banco del estudio anterior de clasificadores, con cuatro consultas simples, cuatro de generación y cuatro de razonamiento. Antes de este ensayo ya se conocían los casos y el desempeño previo de `balanced`. Cada caso conserva una etiqueta de ruta, una respuesta de referencia y controles sobre datos, cantidades o formato. Los 27 controles se aplican a cada brazo. [Prerregistro](../scripts/fixtures/finops-premium-v4-protocol.json) · [Banco de casos](../scripts/fixtures/policy-v4-cases.mjs)

Cada consulta entra por `POST /api/route`, con `mode=ollama`, `classifier=balanced` y caché de respuesta desactivada. Solo cambia `strategy`, que toma los valores `adaptive` o `premium`. El orden se invierte en cada par. Antes de cada consulta se retira el modelo de la memoria y se comprueba que Ollama ya no tiene modelos residentes. El sistema operativo conserva su caché de archivos. Se usa CPU y se procesa una solicitud a la vez.

El observador local conserva el prompt y el modelo solicitados. Activa el flujo incremental para contar fragmentos y fija semilla 20261124, temperatura 0, contexto de 1 024 tokens y salida máxima de 96 tokens en ambos brazos. Comprueba la huella SHA-256 del texto y los dos conteos de tokens contra la respuesta de la API. Cada respuesta debe corresponder a una generación observada, incluso cuando las dos políticas eligen el mismo modelo.

## Cálculo de indicadores

- **Costo de escenario.** Se suman, por consulta, `(tokens de entrada × tarifa de entrada + tokens de salida × tarifa de salida) / 1 000 000`. Las tarifas globales de referencia por millón, en USD, son 0,25/1,50 para económico, 1,50/9 para intermedio y 2/12 para premium. Estos valores transfieren hipotéticamente los conteos que entregó Ollama a un catálogo Gemini. Los tokenizadores y las respuestas pueden diferir. El ensayo transcurrió en local, sin llamadas a Vertex AI. La energía y el costo del equipo quedaron sin medir. [Catálogo verificado el 24/11/2026](../infra/catalogo-vertex-global.json)
- **Ahorro.** Se calcula `100 × (costo premium − costo adaptativo) / costo premium`. Para expresarlo por mil consultas, cada total se multiplica por `1000 / 12`, conservando la misma mezcla y longitud de solicitudes.
- **Índice de eficiencia de routing (RES).** Si `A` es el porcentaje de consultas enviadas al nivel esperado y `S = max(0, ahorro porcentual)`, el índice vale `2 × A × S / (A + S)` sobre 100. Si alguno es cero, vale cero. El valor de referencia para premium es cero por definición del ahorro frente a sí mismo. Un ahorro negativo conserva su signo en el indicador monetario. Los controles de contenido se miden por separado.
- **Calidad.** Se cuentan los controles cumplidos sobre 27 y se promedia ROUGE-L F1 contra una referencia por caso. Un término coincidente puede aparecer en una respuesta incorrecta. Los errores aritméticos o de interpretación requieren leer el texto de la consulta.
- **Latencia y rendimiento.** La latencia de cada solicitud abarca el viaje HTTP de ida y vuelta, la carga del modelo y la inferencia. La tasa efectiva secuencial por estrategia se calcula dividiendo las respuestas satisfactorias por la suma de tiempos de sus solicitudes en segundos. La tasa de pared del ensayo incluye ambos brazos y las operaciones de control entre solicitudes. Una ejecución secuencial con modelos recién cargados no estima la capacidad con usuarios concurrentes.

## Cómo repetirlo

Con los tres modelos descargados, inicie el daemon local y el sitio en las dos primeras terminales, según las instrucciones del estudio emparejado. A continuación ejecute en la raíz del proyecto y cierre ambos servicios tras generar el archivo. [Preparación de Ollama y del sitio](experimento-politicas-v4.md)

```sh
node --test tests/experiment-premium-v4.test.mjs tests/experiment-policies.test.mjs
node scripts/experiment-premium-v4.mjs --run finops-premium-v4-replica.json
```

La evidencia incluye el orden, los nombres y digests de los modelos registrados en Ollama, el ID de solicitud, el texto devuelto, los tokens, las horas y la comprobación de cada control. El resultado corresponde a una ejecución por brazo con el banco conocido y una única semilla. [Datos por respuesta](evidencia/finops-premium-v4.json)

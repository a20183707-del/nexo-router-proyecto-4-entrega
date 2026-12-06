# Informe FinOps de Nexo Router

**Proyecto 4 · Versión 4.1**

Frente a premium fijo, el router adaptativo V4 obtuvo **8,02 % de ahorro de escenario** y **14,75/100 de eficiencia** en doce consultas con inferencia real local. La comparación usa tokens medidos en Ollama y tarifas de catálogo de Gemini.

## Cost Saving Report · V4 adaptativa frente a premium fijo

El enunciado pide medir cuánto se ahorra usando el router. Como referencia, una política envió las doce consultas al modelo premium. La otra aplicó el clasificador calibrado y reservó el nivel premium para las consultas que seleccionó. Ambas produjeron respuestas nuevas en Ollama sobre los mismos doce textos y sus 27 controles. Se aplicó el precio global de Gemini correspondiente a cada nivel a los tokens que reportó Ollama. Las solicitudes fueron secuenciales, con orden alterno, semilla fija y el modelo fuera de memoria al iniciar cada llamada. El throughput de cada política divide sus respuestas entre la suma de su tiempo HTTP. [Método de la comparación con premium](finops-premium-v4.md) · [Veinticuatro generaciones y conteos](evidencia/finops-premium-v4.json)

| Indicador de este ensayo | V4 adaptativa | Premium fijo |
| --- | ---: | ---: |
| Consultas satisfactorias / llamadas al modelo | 12/12 | 12/12 |
| Nivel acorde con la etiqueta | 11/12 | 4/12 |
| Tokens reales de entrada / salida | 912 / 676 | 878 / 486 |
| Total de escenario para las doce consultas | USD 0,00697925 | USD 0,00758800 |
| Costo medio de escenario por consulta | USD 0,00058160 | USD 0,00063233 |
| Costo equivalente por 1 000 consultas | USD 0,581604 | USD 0,632333 |
| Latencia HTTP media | 2,241 s | 3,190 s |
| Throughput (respuestas/s) | 0,446 | 0,313 |
| ROUGE-L F1, escala 0–100 | 21,39 | 53,27 |
| Controles de contenido aprobados | 15/27 | 16/27 |

Por tipo esperado, la latencia media de V4 frente a premium fijo fue 1,114 frente a 2,563 s en consultas simples; 1,373 frente a 2,164 s en generación y 4,237 frente a 4,843 s en razonamiento. Cada comparación de clase contiene cuatro casos.

La diferencia de escenario fue **USD 0,00060875** por doce consultas. El porcentaje de ahorro se obtiene al dividir esa diferencia entre el costo de premium fijo, USD 0,00758800, y multiplicar por 100. El resultado fue **8,02 %**. El menor uso de premium tuvo un costo de calidad en esta muestra: la adaptativa pasó 15/27 controles frente a 16/27 y obtuvo 21,39 frente a 53,27 en ROUGE-L. El costo monetario local y los cargos gestionados efectivos permanecen sin medir. Las longitudes y la tokenización de los modelos de Vertex pueden diferir.

### Costo por solicitud según el modelo seleccionado

Cada promedio divide el gasto hipotético de las consultas asignadas al modelo por el número de consultas de esa fila. La mezcla se observa en esta corrida.

| Política y modelo local | Consultas | Tokens entrada / salida | USD por consulta |
| --- | ---: | ---: | ---: |
| Adaptativa · `smollm2:135m` | 4 | 275 / 151 | 0,00007381 |
| Adaptativa · `qwen2.5:0.5b` | 5 | 358 / 237 | 0,00053400 |
| Adaptativa · `qwen2.5:1.5b` | 3 | 279 / 288 | 0,00133800 |
| Fija · `qwen2.5:1.5b` | 12 | 878 / 486 | 0,00063233 |

### Routing Efficiency Score

La fórmula del proyecto combina acierto de nivel y ahorro de escenario, ambos expresados en porcentajes. Si A es el porcentaje de rutas que coincide con la etiqueta y S es el mayor entre cero y el ahorro porcentual frente a premium fijo, el índice es `2 × A × S / (A + S)`. Cuando ambos son cero se informa cero. Con A = 91,67 y S = 8,02, V4 obtiene **14,75/100**. La política premium fija tiene ahorro cero respecto de sí misma y puntúa 0/100. El índice evalúa enrutamiento y gasto. Los controles de contenido y ROUGE-L de la tabla documentan por separado la calidad del texto. [Definición implementada en este ensayo](../scripts/experiment-premium-v4.mjs)

## Evaluar mi lote · muestra de tres consultas en 4.1

Cada informe de lote dispone de su propio denominador. El ejemplo guardado en 4.1 completó seis generaciones Ollama y tres pares con costo conocido, uno por nivel esperado. La política adaptativa escogió tres modelos distintos. La fija envió las tres consultas al premium. Las dos columnas se han recalculado a partir de los registros de las respuestas. [Abrir la evaluación por lotes](https://nexo-router-lab.renzo-1234.chatgpt.site/#lotes) · [Informe medido en JSON](evidencia/lote-usuario-v41.json)

| Indicador en la muestra 4.1 | Adaptativa | Premium fijo |
| --- | ---: | ---: |
| Aciertos de nivel sobre casos etiquetados | 3/3 | 1/3 |
| Tokens reales de entrada / salida | 190 / 303 | 180 / 526 |
| Costo de escenario en tres casos | USD 0,0032845 | USD 0,0066720 |
| Proyección por mil con la misma mezcla | USD 1,094833 | USD 2,224000 |
| ROUGE-L F1 medio sobre tres referencias | 36,90 % | 23,04 % |

La diferencia fue USD 0,0033875, equivalente a un ahorro de escenario del 50,77 % en estos tres pares. La duración local media por solicitud fue 5,813 s en adaptativa y 7,445 s en premium fijo. El rendimiento secuencial por estrategia fue 0,172 y 0,134 respuestas/s. Este ensayo de lote usa su propia configuración de generación. Los importes proceden de valorar los tokens Ollama con el catálogo Gemini y excluyen consumo eléctrico, equipo y facturación. El 8,02 % de la comparación principal V4 procede de doce pares distintos. En un lote propio incompleto, ahorro y costo por mil se presentan solo si hay pares completos con una misma base monetaria. En un informe sin pares comparables el importe queda desconocido.

## Comparación adicional entre clasificadores adaptativos

Se utilizaron doce consultas por política, con orden alterno, semilla fija, temperatura cero, sin caché de respuesta y una sola solicitud a la vez. Cada generación empezó con los modelos fuera de memoria; los archivos podían seguir en la caché del sistema operativo. Se verificaron la salida del proveedor y los contadores de tokens de cada respuesta. [Metodología](experimento-politicas-v4.md) · [Registro de las 24 generaciones](evidencia/experimento-politicas-v4.json)

| Indicador | Semántico V3 | Calibrado V4 |
| --- | ---: | ---: |
| Rutas económica / intermedia / premium | 6 / 2 / 4 | 4 / 5 / 3 |
| Tokens de entrada / salida | 934 / 648 | 912 / 676 |
| Escenario de inferencia, doce consultas | USD 0,00638650 | USD 0,00697925 |
| Escenario por 1 000 consultas con la misma mezcla | USD 0,532208 | USD 0,581604 |
| Acierto del nivel sobre doce | 10/12 | 11/12 |
| Controles de contenido | 10/27 | 15/27 |
| ROUGE-L F1 medio en escala 0–100 | 17,72 | 21,39 |
| Latencia HTTP media en el equipo local | 2,398 s | 2,058 s |

La diferencia absoluta es **USD 0,00059275** por doce consultas. Dividirla entre USD 0,00638650 da 9,2813 %. Hubo dos promociones de económico a intermedio y una baja de premium a intermedio. El aumento en los casos de generación superó la reducción en razonamiento. El resultado incorpora las diferencias de tokens de las salidas realmente observadas. Cambiar de política puede mejorar criterios de calidad y aumentar el gasto simultáneamente.

## Costo y latencia por tipo de consulta

La clase de cada fila fue fijada de antemano. Las cifras en USD corresponden al escenario de cuatro peticiones. Las latencias incluyen el recorrido completo de la API y la carga del modelo local.

| Tipo esperado | USD semántico | USD calibrado | Media semántico | Media calibrado |
| --- | ---: | ---: | ---: | ---: |
| Simple, 4 peticiones | 0,00029525 | 0,00029525 | 0,997 s | 0,813 s |
| Generación, 4 peticiones | 0,00073725 | 0,00166500 | 1,003 s | 1,333 s |
| Razonamiento, 4 peticiones | 0,00535400 | 0,00501900 | 5,196 s | 4,028 s |

Hubo doce respuestas HTTP satisfactorias por política. Con un tope de 96 tokens de salida, cinco respuestas de cada política quedaron parciales, incluidas sus cuatro tareas de razonamiento. Los nueve pares que seleccionaron el mismo modelo generaron el mismo texto. La calidad de una respuesta truncada debe revisarse antes de usarla. En la prueba ciega independiente de 75 consultas se midió selección de nivel, sin generación ni consumo de respuestas. [Prueba ciega](evaluacion-ciega-v4.md)

## Tarifas y fórmula

| Modelo Gemini global | Entrada USD/1 000 | Entrada en caché USD/1 000 | Salida USD/1 000 | Latencia en GCP |
| --- | ---: | ---: | ---: | --- |
| 3.1 Flash-Lite | 0,00025 | 0,000025 | 0,00150 | Sin medición |
| 3.5 Flash | 0,00150 | 0,000150 | 0,00900 | Sin medición |
| 3.1 Pro Preview | 0,00200 | 0,000200 | 0,01200 | Sin medición |

El catálogo global registra la revisión de tarifas del 24 de noviembre de 2026. Con tarifas por millón, se suman los productos de entrada ordinaria, entrada en caché y salida por sus tarifas respectivas, y se divide entre un millón. El proveedor puede informar tokens de razonamiento como parte de la salida. En este ensayo se tomaron los tokens de los modelos Ollama con entrada ordinaria. Un tokenizador diferente, otra salida o un descuento altera la proyección. [Catálogo reproducible](../infra/catalogo-vertex-global.json) · [Precios del proveedor](https://cloud.google.com/model-garden/pricing?hl=es-419)

## Controles de gasto en el producto

| Estrategia del enunciado | Aplicación en Nexo |
| --- | --- |
| Cambiar umbrales | El laboratorio permite alterar 35 y 70 y compara la selección adaptativa con niveles fijos. |
| Reducir profundidad | El catálogo Vertex de aceptación reserva máximos de 384, 768 o 1 024 tokens de salida según la tarea y configura el nivel de razonamiento cuando el modelo lo admite. |
| Cambiar de modelo | La política adaptativa selecciona económico, intermedio o premium. Una operación aritmética reconocida en automático se resuelve sin invocar al modelo. |
| Reutilizar prompts | La caché privada local admite respuestas a consultas idénticas y elegibles por cinco minutos en la sesión e instancia. El uso de entrada en caché facturado por Vertex se contabiliza por separado si lo informa el proveedor. |
| Limitar cargos | Antes de generar en el proveedor, el router valora la entrada y el máximo de salida con un tope estimado de USD 0,05 por solicitud. |

[Controles FinOps y tarifas de caché](finops-ejecucion-v3.md) · [Validación local](validacion-aritmetica-v4.md)

Con Qwen2.5 0.5B real, 28 solicitudes explícitas produjeron 17 inferencias y 11 aciertos de caché. La validación impidió guardar seis respuestas numéricas incorrectas. La muestra incluyó un primer cuarteto y seis cuartetos suplementarios. Ningún texto ambiguo apareció en ese conjunto; su exclusión se verificó en pruebas controladas. La aritmética automática devolvió 11 sin modelo. [Registro HTTP de V4](evidencia/cache-v4.json)

El ensayo de GCP plantea seis generaciones y una reserva máxima estimada de USD 0,30 de inferencia. El presupuesto operativo indicado es USD 5. Los costos reales de Cloud Run, registros, red y facturación requieren datos de la cuenta. El visor comprueba la coherencia con los tokens y tarifas del expediente cargado. [Ensayo GCP](ensayo-gcp-v4.md) · [Visor de aceptación](visor-gcp-v4.md)

## Escenarios históricos para comparación

El simulador interactivo conserva las tarifas académicas del escenario histórico. Con 100 000 solicitudes, 400 tokens de entrada, 150 de salida y una mezcla 60/30/10, proyecta **USD 40,85 al mes** frente a USD 200,00 con premium fijo. Si la salida media sube a 300, los importes pasan a USD 70,70 y USD 350,00. La vista **FinOps** permite cambiar los supuestos y exportar el CSV.

El ensayo local V3 usó seis consultas por política y comparó adaptación contra premium fijo. Con su propio conjunto observó USD 0,742833 frente a USD 1,405000 por mil, un ahorro hipotético de 47,13 %. Las dos comparaciones V4 usan sus propias generaciones. Cada porcentaje conserva su comparador, mezcla y conjunto de tokens. [Datos del experimento V3](evidencia/experimento-paralelo-v3.json)

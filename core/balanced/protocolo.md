# Política semántica calibrada de Nexo Router

Protocolo fijado el 25 de noviembre de 2026 a las 02:46 UTC, antes del acceso a la evaluación ciega V4. Se reutilizan los tres bancos ya conocidos (24, 48 y 54 consultas), con etiquetas predefinidas de nivel y sin validación humana independiente. Todos se consideran desarrollo. El procedimiento no recibe el nuevo banco V4, sus predicciones ni sus etiquetas.

El modelo estima tres clases mediante regresión logística multinomial. Usa el vector POTION comprimido de 48 dimensiones, su afinidad con los prototipos previos, indicadores generales de la instrucción y medidas acotadas de longitud, magnitudes y número de tareas. Se descartan citas literales y se reducen cláusulas imperativas negadas para evitar clasificar el contenido citado como si fuera una orden del usuario. No se almacenan coincidencias exactas, identificadores de casos, nombres propios ni vectores individuales del banco en el motor distribuido.

El ajuste de referencia emplea las 126 filas con igual peso y la misma ponderación por nivel del corpus combinado equilibrado. Se usa descenso de gradiente de lote completo, inicialización en cero, 700 iteraciones, tasa 0,25 y penalización L2 de 0,012 para coeficientes (intercepto libre). Las 48 coordenadas normalizadas se multiplican por 3; las afinidades semánticas, por 2. Las características binarias conservan su escala unitaria. No se buscan hiperparámetros en el banco nuevo.

La matriz recoge penalizaciones relativas, no importes. Filas: nivel verdadero. Columnas: nivel escogido. Niveles en orden económico, intermedio y premium.

| Verdadero / elegido | Económico | Intermedio | Premium |
|---|---:|---:|---:|
| Económico | 0 | 1 | 3 |
| Intermedio | 2 | 0 | 1 |
| Premium | 5 | 2 | 0 |

Se minimiza la pérdida esperada ponderando cada fila por las probabilidades predichas. Los empates favorecen el menor nivel. La puntuación traduce esa decisión a las bandas de umbral estándar del router, como el promedio de los puntos 12, 52 y 88 ponderado por las probabilidades, limitado a la banda de la decisión. La estrategia fija y los umbrales configurados por el usuario conservan su función. Las probabilidades ajustadas con pocos ejemplos tienen incertidumbre y carecen de validación de calibración en tráfico real.

Se informan exactitud, macro-F1, matriz de confusión, degradación de premium a económico, sobreenrutamiento y costo relativo de sobreenrutamiento manteniendo 128 tokens hipotéticos de salida por solicitud y la entrada estimada. Este último indicador solo compara tarifas de inferencia. Se conserva la evaluación por banco y se añade validación de desarrollo dejando fuera un banco a la vez. La prueba ciega V4 se ejecuta por separado tras la congelación.

## Resultados de desarrollo

| Muestra | Casos | Aciertos semántico V3 | Aciertos calibrado V4 sobre ajuste | Aciertos V4 al entrenar sin ese banco |
|---|---:|---:|---:|---:|
| Banco V1 | 24 | 24 | 24 | 23 |
| Banco V2 | 48 | 35 | 48 | 41 |
| Banco V3 | 54 | 40 | 52 | 51 |
| Total | 126 | 99 | 124 | 115 |

En el ajuste de V4, dos solicitudes económicas pasaron al modelo intermedio y las 42 solicitudes que requerían premium llegaron a ese nivel. Con V3, 12 solicitudes premium habían caído al nivel económico y otras dos al intermedio. La validación de desarrollo que excluye sucesivamente un banco arroja 115 aciertos de 126. Las características se diseñaron con conocimiento de los bancos históricos, por lo que corresponde revisar aparte el resultado del ensayo ciego V4.

| Indicador combinado de desarrollo | V3 semántico | V4 calibrado |
|---|---:|---:|
| Exactitud sobre los 126 casos usados para el ajuste | 78,57 % | 98,41 % |
| Macro-F1 | 78,82 % | 98,41 % |
| Solicitudes enviadas a nivel superior al esperado | 5 | 2 |
| Solicitudes enviadas a nivel inferior al esperado | 22 | 0 |
| Penalizaciones acumuladas de la matriz | 91 | 2 |
| USD adicionales por sobreenrutamiento, suma en 126 solicitudes | 0,004302 | 0,000546 |
| USD por mil solicitudes a salida constante de 128 tokens | 0,44890 | 0,57378 |

La mejora del enrutamiento requiere destinar más consultas complejas a modelos de tarifa mayor. En este escenario de desarrollo, la proyección por mil solicitudes crece aproximadamente 27,82 %. El ahorro de sobrecostos evitables y el costo total responden preguntas distintas. Las cifras son contrafactuales y no incluyen cómputo, tráfico de red o infraestructura.

Para reproducir el ajuste y las matrices de desarrollo, ejecutar `node core/balanced/fit.mjs` y `node core/balanced/evaluate-development.mjs`. Usar `--write` en el primer comando solo para reconstruir el archivo de coeficientes en una copia de trabajo. La corrida ciega se hace con los pesos congelados. [Huella del clasificador](congelacion.json) · [Validación por banco excluido](ajuste.json) · [Matrices y desglose de costos](desarrollo.json)

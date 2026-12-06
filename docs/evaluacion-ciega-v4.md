# V4: evaluación ciega y errores de asignación

En las mismas 75 consultas, el semántico de V3 acertó 36 y la política equilibrada de V4 acertó 54. Las dos versiones eligieron niveles distintos en 36 casos: V4 corrigió 23, perdió 5 aciertos de V3 y cambió entre dos niveles incorrectos en 8.

| Métrica | V3 semántico | V4 equilibrado |
| --- | ---: | ---: |
| Exactitud | 48,00 % | 72,00 % |
| Macro-F1 | 45,81 % | 71,43 % |
| Cobertura de premium (recall) | 16,00 % | 60,00 % |
| Premium enviado al económico | 19/25 (76,00 %) | 4/25 (16,00 %) |
| Económico enviado al premium | 4/25 (16,00 %) | 4/25 (16,00 %) |

Las tasas de desvío usan como denominador los 25 casos de la clase esperada correspondiente. Las direcciones tienen consecuencias distintas: enviar razonamiento al nivel económico puede reducir la capacidad disponible, y escalar preguntas simples puede aumentar el costo. Este ensayo mide decisiones de ruta; su efecto real sobre calidad o gasto requiere respuestas y consumo observados.

## Diseño del banco

Se fijaron cinco consultas por combinación de dominio y nivel en telecomunicaciones, educación, logística, gestión y software. Cada caso tiene una justificación y un desafío editorial preasignado. Se incluyeron 12 consultas ambiguas, 8 razonamientos breves y 5 extracciones directas de 376 a 390 caracteres. Las etiquetas se elaboraron con asistencia de IA, sin revisión humana independiente. Se descartaron duplicados textuales normalizados frente a los bancos de 24, 48 y 54 casos. La distribución balanceada no representa la mezcla de tráfico de un cliente concreto.

Las consultas se redactaron sin consultar el calibrador V4, se fijaron fuera del proyecto el 2026-11-25T02:48:12Z (UTC) y se incorporaron después de que se congelara el motor, el 2026-11-25T02:48:56Z. Los clasificadores recibieron únicamente el texto. La muestra es pequeña; una diferencia puntual no demuestra superioridad estadística.

## Matrices y desgloses

Filas: nivel esperado. Columnas: nivel elegido.

| Clasificador y nivel esperado | Económico | Intermedio | Premium |
| --- | ---: | ---: | ---: |
| V3 semántico · Económico | 18 | 3 | 4 |
| V3 semántico · Intermedio | 7 | 14 | 4 |
| V3 semántico · Premium | 19 | 2 | 4 |
| V4 equilibrado · Económico | 16 | 5 | 4 |
| V4 equilibrado · Intermedio | 0 | 23 | 2 |
| V4 equilibrado · Premium | 4 | 6 | 15 |

| Dominio | N | Aciertos V3 | Aciertos V4 |
| --- | ---: | ---: | ---: |
| telecom | 15 | 9 | 10 |
| educacion | 15 | 5 | 11 |
| logistica | 15 | 9 | 10 |
| gestion | 15 | 8 | 10 |
| software | 15 | 5 | 13 |

| Desafío preasignado | N | Aciertos V3 | Aciertos V4 |
| --- | ---: | ---: | ---: |
| extracción extensa | 5 | 1 | 0 |
| consulta directa | 5 | 5 | 4 |
| dato literal | 8 | 6 | 7 |
| ambigua | 12 | 5 | 10 |
| negación | 12 | 4 | 8 |
| redacción | 6 | 4 | 6 |
| múltiples instrucciones | 10 | 6 | 10 |
| formato | 5 | 3 | 5 |
| razonamiento breve | 8 | 1 | 1 |
| decisión | 3 | 1 | 3 |
| diagnóstico | 1 | 0 | 0 |

| Longitud en caracteres | N | Aciertos V3 | Aciertos V4 |
| --- | ---: | ---: | ---: |
| 250-o-mas | 5 | 1 | 0 |
| hasta-90 | 21 | 13 | 11 |
| 91-a-249 | 49 | 22 | 43 |

Razonamiento breve: 1/8 en V3 y 1/8 en V4. Extracción literal en textos largos: 1/5 en V3 y 0/5 en V4. Formulaciones ambiguas: 5/12 en V3 y 10/12 en V4. Estas celdas tienen tamaños pequeños y permiten ubicar fallos concretos para una revisión posterior.

## Discrepancias

Todos los casos en que al menos una versión difiere de la etiqueta se listan abajo. El JSON también incluye la consulta, justificación, predicción de ambos enfoques y detalle de cada fallo.

| Caso | Esperado | V3 | V4 |
| --- | --- | --- | --- |
| B01 | Económico | Premium | Premium |
| B02 | Económico | Económico | Intermedio |
| B05 | Económico | Económico | Intermedio |
| B07 | Económico | Intermedio | Premium |
| B09 | Económico | Premium | Intermedio |
| B10 | Económico | Intermedio | Económico |
| B13 | Económico | Premium | Premium |
| B18 | Económico | Económico | Intermedio |
| B22 | Económico | Premium | Premium |
| B25 | Económico | Intermedio | Intermedio |
| B28 | Intermedio | Premium | Intermedio |
| B33 | Intermedio | Económico | Intermedio |
| B34 | Intermedio | Económico | Intermedio |
| B39 | Intermedio | Premium | Intermedio |
| B40 | Intermedio | Intermedio | Premium |
| B41 | Intermedio | Económico | Intermedio |
| B43 | Intermedio | Económico | Intermedio |
| B44 | Intermedio | Premium | Premium |
| B45 | Intermedio | Económico | Intermedio |
| B46 | Intermedio | Económico | Intermedio |
| B48 | Intermedio | Premium | Intermedio |
| B50 | Intermedio | Económico | Intermedio |
| B51 | Premium | Económico | Económico |
| B52 | Premium | Premium | Económico |
| B53 | Premium | Intermedio | Premium |
| B54 | Premium | Económico | Premium |
| B55 | Premium | Económico | Premium |
| B56 | Premium | Económico | Intermedio |
| B57 | Premium | Económico | Premium |
| B58 | Premium | Económico | Premium |
| B59 | Premium | Económico | Intermedio |
| B60 | Premium | Económico | Premium |
| B61 | Premium | Económico | Económico |
| B62 | Premium | Económico | Premium |
| B64 | Premium | Económico | Intermedio |
| B65 | Premium | Económico | Económico |
| B66 | Premium | Económico | Intermedio |
| B67 | Premium | Económico | Intermedio |
| B70 | Premium | Económico | Intermedio |
| B71 | Premium | Económico | Premium |
| B72 | Premium | Intermedio | Premium |
| B73 | Premium | Económico | Premium |
| B74 | Premium | Económico | Premium |
| B75 | Premium | Económico | Premium |

## Reproducibilidad

La corrida se registró a las 2026-11-25T02:50:58.481Z (UTC). El corpus tiene SHA-256 `7b062b5bf748c7e9a70c5599ac7313d43780762ea420e0599056a3cb1dfe64f3`. El CLI verifica las huellas de V4 y usa una copia exacta del motor V3 del commit `88c9bb6816a7327b5d78536c95d9422b74050d11`. Las dependencias semánticas idénticas de ambas versiones se comparten sin copiar pesos adicionales. El navegador no necesita cargar el corpus ni el motor histórico para usar el laboratorio.

```sh
node scripts/eval-ciego-v4.mjs > comparacion-local-v4.json
node --test tests/eval-ciego-v4.test.mjs
```

[Resultados y justificaciones](evidencia/evaluacion-ciega-v4.json) · [Corpus congelado](../core/corpus-ciego-v4.json)

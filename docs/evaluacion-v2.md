# Evaluación de enrutamiento de v2

Se ejecutaron los motores histórico y actual con la estrategia adaptativa, el clasificador por reglas y sus umbrales por defecto. Se comparó el nivel seleccionado con la etiqueta de cada consulta. Todas las cifras se refieren al enrutamiento.

| Muestra | Casos | Aciertos v1 | Aciertos v2 | Macro-F1 v1 | Macro-F1 v2 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Regresión histórica de v1 | 24 | 23 (95.83 %) | 24 (100.00 %) | 95.82 % | 100.00 % |
| Muestra adicional fijada antes de medir v2 | 48 | 33 (68.75 %) | 33 (68.75 %) | 68.29 % | 68.29 % |

La regresión histórica usa las 24 consultas de v1 y contiene casos considerados al desarrollar v2. Las 48 consultas adicionales se fijaron antes de inspeccionar las reglas modificadas y antes de aplicar ambos motores a esta muestra. Contiene 16 consultas por nivel, con 8 de soporte de telecomunicaciones y 8 generales en cada nivel. Incluye extracción de datos, verbos citados como parte del texto, redacción, cálculos aplicados y decisiones con información incompleta. Las etiquetas son criterios de esta evaluación elaborados con asistencia de IA y pendientes de revisión humana.

Macro-F1 es la media de las puntuaciones F1 de los tres niveles. Para cada nivel, F1 = 2 × aciertos del nivel / (veces que se esperaba ese nivel + veces que se seleccionó). El detalle JSON incluye precisión y exhaustividad por nivel. La muestra equilibra las clases por diseño y no permite extrapolar los porcentajes a la mezcla de tráfico de una mesa de ayuda.

## Regresión histórica de v1

Las filas indican el nivel esperado y las columnas el nivel seleccionado.

| Versión y nivel esperado | Económico | Estándar | Premium |
| --- | ---: | ---: | ---: |
| v1 · Económico | 8 | 0 | 0 |
| v1 · Estándar | 0 | 8 | 0 |
| v1 · Premium | 1 | 0 | 7 |
| v2 · Económico | 8 | 0 | 0 |
| v2 · Estándar | 0 | 8 | 0 |
| v2 · Premium | 0 | 0 | 8 |

### Consultas con discrepancias

| Caso | Consulta | Esperado | v1 | v2 |
| --- | --- | --- | --- | --- |
| R05 | Un proveedor ofrece 99,5 % de disponibilidad y otro 99,9 %. Calcula la indisponibilidad mensual esperada y recomienda uno para una clínica. | Premium | Económico | Premium |

## Muestra adicional fijada antes de medir v2

Las filas indican el nivel esperado y las columnas el nivel seleccionado.

| Versión y nivel esperado | Económico | Estándar | Premium |
| --- | ---: | ---: | ---: |
| v1 · Económico | 14 | 1 | 1 |
| v1 · Estándar | 4 | 11 | 1 |
| v1 · Premium | 6 | 2 | 8 |
| v2 · Económico | 14 | 1 | 1 |
| v2 · Estándar | 4 | 11 | 1 |
| v2 · Premium | 6 | 2 | 8 |

### Consultas con discrepancias

| Caso | Consulta | Esperado | v1 | v2 |
| --- | --- | --- | --- | --- |
| H06 | En la frase «mañana voy a analizar la situación», ¿cuál es el verbo en infinitivo? | Económico | Premium | Premium |
| H12 | En la lista rojo, azul, verde, indica el último elemento. | Económico | Estándar | Estándar |
| H18 | Pasa esta frase del singular al plural: la estudiante revisó su entrega. | Estándar | Económico | Económico |
| H20 | Dame cuatro nombres cortos para un club universitario de lectura. | Estándar | Económico | Económico |
| H21 | Ordena estos datos en una tabla con dos columnas, sede y estado: Cusco activo, Puno en revisión, Piura activo. | Estándar | Económico | Económico |
| H30 | Dale un tono más formal a este texto: oye, pásame el acta cuando puedas. | Estándar | Económico | Económico |
| H32 | Redacta un correo breve cuyo asunto sea «Comparar proveedores» para invitar a una reunión el martes. | Estándar | Premium | Premium |
| H33 | Dos sedes tienen igual caudal contratado, pero una solo se degrada cuando llueve. Propón dos causas distinguibles y cómo descartar cada una sin interrumpir el servicio. | Premium | Estándar | Estándar |
| H36 | Una tienda observa mayor ingreso y menor margen después de lanzar un descuento. Plantea explicaciones alternativas y los datos que permitirían diferenciarlas. | Premium | Económico | Económico |
| H37 | Necesito enviar 12 GB en 20 minutos. Tenemos 100 Mbps con rendimiento útil del 70 %. ¿Alcanza? Muestra supuestos y margen. | Premium | Económico | Económico |
| H39 | En horas punta aumenta el retardo, pero la interfaz del router sigue por debajo de 50 %. Diseña una prueba que distinga colas, radio y ruta externa. | Premium | Estándar | Estándar |
| H42 | Hay presupuesto para una sola capacitación. Recomienda entre dos cursos con distintas tasas de aprobación y distinta dificultad; indica qué información falta. | Premium | Económico | Económico |
| H46 | Una prueba detecta 90 % de casos y da 5 % de falsos positivos. Si la prevalencia es 1 %, calcula la probabilidad posterior y explica el resultado. | Premium | Económico | Económico |
| H47 | El proveedor promete recuperar antes que con el enlace actual, sin explicar el trayecto del respaldo. ¿Qué evidencia pedirías para decidir si el cambio reduce la indisponibilidad? | Premium | Económico | Económico |
| H48 | Alguien afirma que subir el precio causó la caída de pedidos porque ocurrió antes. Esboza una comparación que separe ese efecto de la estacionalidad. | Premium | Económico | Económico |

## Reproducción

Fecha de fijación del banco adicional en Lima: 2026-11-24. Corrida de referencia (UTC): 2026-11-25T01:30:06.285Z.

El comando funciona desde el directorio raíz de la descarga ZIP con Node.js 22 o posterior.

```sh
node scripts/compare-versions.mjs > comparacion-local.json
node --test tests/holdout.test.mjs
```

La copia de solo lectura del motor v1 procede del commit 0c45f84922fa93cc57a4cd5cbc2340ae4145a419. El programa verifica su contenido y ambos corpus antes de evaluar. El informe JSON contiene los SHA-256, todas las predicciones, cambios de selección y fallos. La hora de ejecución varía en cada corrida.

[Resultados desagregados](evidencia/comparacion-v2.json)

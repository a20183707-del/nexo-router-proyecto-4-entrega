# Evaluación ciega del enrutador v3

Se compararon tres clasificadores sobre las mismas 54 consultas nuevas en castellano. Solo se pasó el texto de la consulta al motor. Cada etiqueta y justificación se fijó antes de obtener las predicciones. Quien preparó el banco no consultó las reglas modificadas, los pesos ni los prototipos para escribirlo. El responsable del clasificador confirmó la congelación del código sin inspeccionar el nuevo corpus. Las etiquetas fueron elaboradas con asistencia de IA y están pendientes de revisión humana.

| Clasificador | Aciertos | Exactitud | Macro-F1 | Fallos |
| --- | ---: | ---: | ---: | ---: |
| Reglas | 38/54 | 70,37 % | 70,20 % | 16 |
| Híbrido | 39/54 | 72,22 % | 72,03 % | 15 |
| Semántico | 40/54 | 74,07 % | 74,72 % | 14 |

Cada nivel aporta 18 casos. Hay 9 consultas de cada dominio: redes, educación, logística, administración, comercio y sistemas. Cada combinación de dominio y nivel aporta tres ejemplos. Hay instrucciones con negaciones, verbos al final, textos citados y tareas con varios pasos. Una verificación automática descarta coincidencias textuales exactas normalizadas con los dos bancos anteriores. Los dominios y el castellano de esta muestra acotan el alcance de las conclusiones.

La exactitud es el porcentaje de niveles elegidos que coincide con la etiqueta predefinida. Macro-F1 promedia F1 de los tres niveles con el mismo peso. En cada matriz las filas son los niveles esperados y las columnas los seleccionados.

| Método y nivel esperado | Económico | Estándar | Premium |
| --- | ---: | ---: | ---: |
| Reglas · Económico | 18 | 0 | 0 |
| Reglas · Estándar | 7 | 11 | 0 |
| Reglas · Premium | 8 | 1 | 9 |
| Híbrido · Económico | 18 | 0 | 0 |
| Híbrido · Estándar | 6 | 12 | 0 |
| Híbrido · Premium | 8 | 1 | 9 |
| Semántico · Económico | 16 | 1 | 1 |
| Semántico · Estándar | 5 | 13 | 0 |
| Semántico · Premium | 7 | 0 | 11 |

El método semántico tuvo 40 aciertos y el de reglas 38 en las mismas consultas (diferencia neta de 2 casos). En el semántico, 7 de las 18 tareas etiquetadas como premium se derivaron al nivel económico. Con esta muestra no se establece superioridad estadística ni se estima el rendimiento en tráfico real.

## Desacuerdos

La siguiente tabla recoge todos los casos en que al menos un método difiere de la etiqueta. El JSON contiene el texto completo y la justificación de los 54 casos, las predicciones de cada método, precisión y exhaustividad por clase, y los resultados por dominio.

| Caso | Esperado | Reglas | Híbrido | Semántico |
| --- | --- | --- | --- | --- |
| C12 | Económico | Económico | Económico | Estándar |
| C14 | Económico | Económico | Económico | Premium |
| C19 | Estándar | Económico | Económico | Económico |
| C21 | Estándar | Económico | Económico | Económico |
| C23 | Estándar | Económico | Económico | Estándar |
| C24 | Estándar | Económico | Económico | Estándar |
| C25 | Estándar | Económico | Económico | Económico |
| C28 | Estándar | Económico | Estándar | Económico |
| C31 | Estándar | Económico | Económico | Económico |
| C37 | Premium | Económico | Económico | Económico |
| C38 | Premium | Económico | Económico | Económico |
| C39 | Premium | Económico | Económico | Económico |
| C40 | Premium | Económico | Económico | Económico |
| C41 | Premium | Económico | Económico | Económico |
| C46 | Premium | Económico | Económico | Económico |
| C49 | Premium | Económico | Económico | Premium |
| C50 | Premium | Económico | Económico | Económico |
| C52 | Premium | Estándar | Estándar | Premium |

## Reproducción

Corpus fijado en UTC el 2026-11-25T02:05:06Z con SHA-256 `cbad51774dcfd525f3ad08f8ac7f6e74a09d2202762980a7a278f5a996051a33`. Corrida de referencia: 2026-11-25T02:06:15.146Z. Las huellas de los archivos del clasificador y los pesos quedan registradas en el JSON.

```sh
node scripts/eval-ciego-v3.mjs > informe-local.json
```

[Resultados, justificaciones y predicciones](evidencia/evaluacion-ciega-v3.json) · [Corpus congelado](../core/corpus-ciego-v3.json)

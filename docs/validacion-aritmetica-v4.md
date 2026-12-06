# Aritmética comprobable y reutilización de respuestas

En el ensayo V3, el modelo Ollama respondió «9» a «7 más 4». Una segunda solicitud de la misma sesión recibió la respuesta equivocada desde la caché. V4 incorpora un cálculo local exacto y un criterio de admisión para esta clase de consultas. [Tres solicitudes observadas en V3](evidencia/cache-v3.json)

## Probar la diferencia

1. En el Laboratorio, elija **Automática** y escriba «Escribe solamente el resultado en cifras: 7 más 4.» El resultado calculado es 11. El cálculo local requiere cero llamadas a un modelo.
2. En una instalación con Ollama habilitado, elija **Ollama local** y active la caché. El modelo responde y la comprobación compara su salida con 11. La decisión de guardar tiene en cuenta el resultado de la comparación y los controles existentes de sesión, longitud, completitud y vencimiento.
3. Inspeccione la salida original, el estado de comprobación y los contadores de llamadas. Un modelo que contesta «9» produce una salida incorrecta y la respuesta se excluye de la caché. En una repetición puede generar algo diferente.

| Salida de modelo ante «7 más 4» | Comprobación | Admisión en caché |
| --- | --- | --- |
| `11`, `Respuesta: 11` o `7 + 4 = 11.` | `confirmed`, valor observado 11 | Elegible si cumple los demás controles |
| `9` o `7 + 4 = 9` | `incorrect`, valor observado 9, esperado 11 | Excluida |
| `Podría ser 11`, `9 o 11`, `3 + 8 = 11` | `unverified`, valor observado desconocido | Excluida |

La validación confirma el valor numérico final de la operación escrita. Una explicación libre se conserva como respuesta del modelo y queda sin verificar. Si el modelo escribe también la operación, debe coincidir con la consultada. Para una pregunta fuera de este dominio se aplica la política correspondiente al modo de ejecución. [Controles de reutilización](finops-ejecucion-v3.md)

## Resultados observados con Ollama

Se probó la ruta normal `POST /api/ask` con la consulta «Escribe solamente el resultado en cifras: 7 más 4.». En modo automático devolvió `7 + 4 = 11.` mediante el cálculo local, con cero generaciones. Para contrastar el resultado se forzó Ollama con `cache:true` y el modelo local Qwen2.5 0.5B. Cada cuarteto contiene tres solicitudes de la sesión A y una solicitud idéntica de una sesión B independiente.

La primera corrida generó dos respuestas correctas y reutilizó la primera respuesta de A dos veces. Como en esta muestra no apareció una respuesta equivocada, se definió una serie complementaria de hasta seis cuartetos para observar errores y salidas ambiguas. Se conservan los seis cuartetos completos, en el orden en que se realizaron. Los UUID de sesión se representan como A y B. Cada petición tiene su propio identificador.

| Resultado de los siete cuartetos | Conteo |
| --- | ---: |
| Solicitudes que forzaron Ollama | 28 |
| Generaciones reales confirmadas en el registro HTTP del daemon | 17 |
| Respuestas confirmadas generadas (`miss`) | 11 |
| Reutilizaciones confirmadas con cero tokens nuevos (`hit`) | 11 |
| Respuestas numéricas incorrectas excluidas (`bypass`) | 6 |
| Salidas ambiguas observadas con este prompt | 0 |

En el cuarto cuarteto complementario, A recibió **9** en su primer intento. El servidor excluyó la respuesta. El siguiente intento devolvió **11** y el tercero recuperó ese mismo resultado con el identificador de la generación correcta. B volvió a generar **11** con un identificador distinto. En otra serie, dos errores consecutivos de A quedaron excluidos antes de que se obtuviera 11. Las sesiones B invocaron al proveedor en las siete corridas, independientemente de los aciertos previos de A.

La rama ambigua se verificó con el doble de prueba que devuelve `11 o 9`, fuera del conteo de generaciones reales. La serie es ilustrativa: se amplió tras la primera corrida, las generaciones no usaron una semilla fija y sus proporciones no estiman la tasa de error del modelo. [Registro íntegro V4 con IDs, respuestas y conteos del daemon](evidencia/cache-v4.json) · [Prueba reproducible de la rama ambigua](../tests/api-arithmetic-v4.test.mjs)

Para obtener un nuevo cuarteto, ejecute `node scripts/check-cache.mjs --execute http://127.0.0.1:8080 cache-observada.json` con el sitio local y un modelo estándar instalado. `--plan` muestra la sintaxis sin acceder a la red.

## Qué cálculos se admiten

Se reconoce la expresión completa. Se admiten suma, resta, multiplicación y división, signos positivos y negativos, paréntesis y precedencia usual. También se admiten `más`, `menos`, `por`, `entre`, `multiplicado por` y `dividido entre`. `0,1 + 0.2` produce el valor exacto `0.3`. `Calcula 1/3` produce `1/3`. Las fracciones se reducen con enteros de precisión arbitraria. Se usa decimal exacto cuando basta con un máximo de 18 posiciones. El valor `1.3750` en una respuesta deja explícitas sus posiciones decimales en contextos donde `1.375` podría identificar miles.

Las fechas, los horarios, las unidades, las peticiones sobre sistemas y los números aislados se derivan al flujo que corresponda. Para `10/11` o `10-11` sin contexto se conserva la ambigüedad. Para pedir la operación se puede escribir `Calcula 10/11` o `10 - 11`. Se omite la agrupación ambigua de miles y se rechazan potencias, notación científica y porcentajes. Un resultado aproximado puede diferir de una fracción exacta.

| Límite | Comportamiento |
| --- | --- |
| Longitud de consulta | Hasta 320 caracteres para reconocer esta clase. Una entrada mayor continúa por el flujo general. |
| Operandos y operaciones | Cada operando admite hasta 12 cifras enteras y 6 decimales. Una expresión admite hasta 16 operadores binarios. |
| Valores intermedios | Numerador y denominador reducidos deben tener menos de `10^30` en magnitud. |
| División por cero o límite numérico superado | Se explica la condición y se devuelve `result: null`. Ninguna respuesta del modelo puede confirmarse para ese cálculo. |

## Reproducción

Desde la raíz del proyecto, ejecute `node --test tests/arithmetic.test.mjs`. La prueba reproduce el defecto histórico a partir de las salidas registradas, comprueba el orden de las operaciones, los límites, las abstenciones y más de mil combinaciones de suma, resta y multiplicación con ambos signos. Esta prueba del componente usa respuestas conocidas. Una corrida de Ollama o del servicio desplegado se identifica mediante su propio registro HTTP. [Módulo](../core/arithmetic.mjs) · [Pruebas](../tests/arithmetic.test.mjs)

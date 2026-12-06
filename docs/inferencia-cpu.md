# Inferencia local en el navegador con CPU

En **Inferencia en tu equipo**, seleccione CPU para generar una respuesta libre con los pesos del modelo en el navegador. Se requiere un navegador moderno con WebAssembly, SIMD y Web Workers. La primera ejecución necesita conexión a jsDelivr y Hugging Face para cargar el motor, el tokenizador, la configuración y los pesos. La consulta se procesa en el dispositivo.

| Nivel | Modelo | Peso principal q4 |
| --- | --- | --- |
| Económico | SmolLM2 135M Instruct | 182 MB |
| Intermedio | Qwen2.5 0.5B Instruct | 786 MB |
| Premium | Qwen2.5 1.5B Instruct | 1,79 GB |

Los tamaños son los de `onnx/model_q4.onnx`, en unidades decimales. La memoria necesaria para ejecutar cada modelo supera el tamaño de su archivo. SmolLM2 se entrenó principalmente para inglés y su desempeño en español puede variar. La selección manual permite elegir un Qwen cuando el dispositivo dispone de memoria suficiente. [SmolLM2](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct/tree/main/onnx) · [Qwen 0.5B](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct/tree/main/onnx) · [Qwen 1.5B](https://huggingface.co/onnx-community/Qwen2.5-1.5B-Instruct/tree/main/onnx)

## Usar el motor

1. Escriba una consulta y revise el nombre del modelo y el tamaño antes de iniciar. Puede usar la selección automática por complejidad o fijar el nivel. En navegadores que declaran hasta 4 GB de memoria, el valor inicial es económico.
2. Pulse **Descargar y responder con CPU**. El mismo clic autoriza los archivos del modelo mostrado e inicia la generación. La vista indica la descarga por archivo y presenta el texto que va produciendo el modelo.
3. Al finalizar aparecen tokens de entrada, tokens de salida y segundos de generación. Una consulta admite 768 tokens de contexto (incluyendo la plantilla) y hasta 96 tokens nuevos. La métrica de salida incluye los tokens especiales que emitió el modelo.
4. Pulse **Cancelar** para interrumpir una descarga o generación y liberar la sesión. Los archivos completos que el navegador conserve en su caché pueden reutilizarse al volver. Los archivos incompletos pueden volver a descargarse. La caché es específica del origen y puede ser desalojada por el navegador.

## Implementación y comprobación

Se utiliza Transformers.js 3.7.6, ONNX Runtime Web, ejecución WASM en un Web Worker dedicado y un hilo de cómputo. Cada nivel fija la revisión exacta del repositorio del modelo. El tokenizador aplica la plantilla de chat y el modelo decodifica sus propios tokens. Si el navegador no dispone de memoria o pierde conectividad, la aplicación muestra el fallo. Una inferencia sin respuesta se puede reintentar con un modelo menor. [Versión del runtime](https://github.com/huggingface/transformers.js/releases/tag/3.7.6)

La ejecución CPU no consume una API comercial. La electricidad y el equipo forman parte de su costo local y quedan fuera de la estimación en USD.

La prueba `node --test tests/cpu-llm.test.mjs` comprueba la elección de niveles, las opciones del runtime, el conteo, la conversión a texto, la reutilización de sesión y los fallos con un runtime controlado. Para comprobar los pesos reales, abra la página, cargue el nivel económico y envíe una consulta nueva. La evidencia de una ejecución real debe incluir el dispositivo, el navegador, el modelo, la respuesta y sus conteos.

## Pruebas con pesos reales

El motor compartido por la vista CPU generó las siguientes respuestas con SmolLM2-135M-Instruct q4 en Linux x64, Node.js 24.22.3, ONNX Runtime Web/WASM y un hilo. Se inició un proceso nuevo por consulta. Se conservaron los textos tal como los emitió el modelo.

| Consulta | Respuesta literal | Tokens entrada / salida | Generación | Con carga local |
| --- | --- | ---: | ---: | ---: |
| What is the capital of Peru? Answer with just the city name. | The capital of Peru is Lima. | 44 / 8 | 1,797 s | 4,688 s |
| ¿Cuál es la capital del Perú? Responde en una sola palabra. | El capital del Perú es: Lima. | 51 / 10 | 2,130 s | 5,026 s |

Ambas respuestas identificaron Lima. Las dos agregaron palabras pese al formato solicitado. En español, el modelo usó «El capital» al referirse a la ciudad capital. Los dos casos evalúan el mismo hecho. [Registro JSON, revisiones, huellas SHA-256 y mediciones](evidencia/inferencia-cpu-real.json).

### Reproducción

Para repetir la generación desde la interfaz, seleccione el nivel económico, pegue cada consulta de la tabla y autorice la carga de archivos. El navegador y la CPU del equipo afectarán los tiempos.

Para reproducir el procedimiento usado en la evidencia, descargue la revisión `a91318be21aeaf0879874faa161dcb40c68847e9` de `HuggingFaceTB/SmolLM2-135M-Instruct` y el runtime de navegador `@huggingface/transformers@3.7.6`. Compare las ocho huellas con el registro. El arnés Node importa ese bundle con detección de entorno de navegador activada, implementa Cache Storage y devuelve archivos predescargados mediante la interfaz fetch. ONNX Runtime Web recibe el binario WASM de esa versión. A continuación se invoca `createCPUSession` de `ui/cpu-worker.mjs` con el runtime cargado, el nivel `economy` y cada consulta. La plantilla de chat, el tokenizador y la generación son los del modelo. Para comparar la medición con carga local, reinicie el proceso entre consultas. La validación en Node cubre la inferencia con los binarios presentes en disco.

### Comprobación en el navegador de prueba

En Chrome de la vista previa del Site se abrió **Dispositivo**, se escribió la misma consulta en español y se confirmó **Descargar y responder con CPU** para el nivel económico. La interfaz mostró el progreso al 100 % para el archivo ONNX y, posteriormente, la respuesta literal «El capital del Perú es: Lima.». El panel indicó 51 tokens de entrada, 10 tokens generados y 2,2 s de generación. Esta medición de interfaz tiene resolución de una décima de segundo. Corresponde al navegador de prueba y al modelo económico. El tiempo de descarga y el comportamiento en los equipos de visitantes se evalúan por separado.

### Nivel intermedio y límite de memoria del entorno

Qwen2.5 0.5B Instruct q4 procesó en Node.js, CPU/WASM y un hilo la consulta «¿Cuál es la capital del Perú? Responde en una sola palabra.». Devolvió **Lima**, con 46 tokens de entrada y 3 de salida. La generación duró 3,482 s y la operación con carga de los archivos locales, 8,621 s. El conteo de salida incorpora los tokens especiales del modelo. Esta observación corresponde a una consulta ejecutada con la revisión 516c8d04add8a80c5228f32102b57953b8d421a9.

En esta prueba del nivel intermedio se midió un pico de 4,82 GiB de memoria residente y un mínimo de 2,31 GiB de memoria disponible en la máquina. Para Qwen2.5 1.5B q4, cuya descarga principal es cercana a 1,79 GB, extrapolar ese pico por la razón de tamaños daría aproximadamente 11 GiB. El entorno compartido cuenta con 9,73 GiB físicos y carece de swap. Se dejó pendiente ejecutar el nivel premium en una máquina con mayor margen. Esa extrapolación es una estimación de seguridad para este entorno, no un requisito oficial del modelo.

## Routing adaptativo en dos casos de telecomunicaciones

Los dos ensayos usaron la misma función de la interfaz, `selectCPU(consulta, "adaptive")`, seguida de `createCPUSession` con la consulta original y el nivel elegido. El clasificador por reglas aplicó umbrales de 35 y 70. La inferencia real se ejecutó en Node.js 24.22.3 con ONNX Runtime Web/WASM, un hilo y un proceso nuevo por modelo.

| Consulta | Ruta seleccionada | Tokens E/S | Generación | Calidad del texto |
| --- | --- | ---: | ---: | --- |
| ¿Qué es el jitter en una red? | Simple, puntaje 12; económico, SmolLM2 135M | 41 / 96 | 15,322 s | Repitió expresiones en inglés. Omitió que los paquetes pueden experimentar retardos diferentes. |
| Redacta un aviso breve de mantenimiento para usuarios: el jueves de 10 a 11 se interrumpirá el acceso a Internet. | Generación, puntaje 46; intermedio, Qwen2.5 0.5B | 63 / 96 | 63,385 s | Mencionó el jueves y la interrupción de Internet. Omitió el horario 10–11, agregó «10 de noviembre» y problemas técnicos sin sustento, y dejó una oración incompleta. |

Ambas rutas coincidieron con el nivel previsto en el proyecto. En ambos casos la salida alcanzó el límite de 96 tokens y resultó insuficiente frente a la referencia. Para repetir los ensayos en la interfaz, seleccione CPU y **Automática según la consulta**, use los textos de la tabla y autorice sólo el modelo que se muestre. [Textos completos, tiempos y criterios en el JSON](evidencia/inferencia-cpu-real.json) · [Referencia técnica para variación de retardo IP, RFC 3393](https://www.rfc-editor.org/rfc/rfc3393).

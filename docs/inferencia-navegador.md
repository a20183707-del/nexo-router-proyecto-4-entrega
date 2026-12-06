# Inferencia local con WebGPU

La vista de dispositivo clasifica una consulta, recomienda un modelo Qwen2.5 y permite generar texto en el navegador. Es independiente de las plantillas de demostración y de Vertex AI. Se puede usar sin una cuenta en una nube comercial. Consume datos, almacenamiento, energía y memoria del equipo.

## Operación

1. Abre la vista de inferencia en dispositivo mediante HTTPS. El sitio comprueba que WebGPU devuelve un adaptador con la característica shader-f16.
2. Escribe hasta 2.000 caracteres. La estrategia automática aplica el clasificador del router a la instrucción. También puedes seleccionar un nivel para repetir una consulta en otro modelo.
3. Revisa el modelo recomendado y el volumen aproximado. Autoriza la carga con el botón. Esa acción crea un Web Worker dedicado y recupera el motor, el programa WebAssembly y los pesos que falten en la caché.
4. Cuando aparezca «Modelo listo», selecciona **Generar respuesta**. El tiempo publicado mide la generación y excluye la carga. El límite es de 256 tokens de salida. La interfaz presenta los conteos de tokens cuando el propio motor los devuelve.
5. Usa **Cancelar y liberar GPU** durante una operación o **Liberar memoria GPU** cuando el modelo esté inactivo. Al cambiar de nivel se termina el worker anterior y la nueva descarga requiere otra confirmación. Los archivos en caché pueden borrarse desde la configuración de almacenamiento del navegador.

El modelo recibe la consulta dentro de un Web Worker del mismo origen. Las conexiones externas descargan el módulo de WebLLM, el programa compilado y los pesos. El modo WebGPU no utiliza el endpoint /api/route ni crea un registro servidor de las consultas. Un dispositivo sin el soporte requerido recibe una indicación de incompatibilidad y la vista mantiene deshabilitados sus controles de generación. El costo monetario de la ejecución local y el ahorro frente a un proveedor quedan sin estimar.

## Catálogo verificado

| Nivel | Modelo cuantizado q4f16_1 | Repositorio del modelo, aprox. | Referencia de memoria GPU |
| --- | --- | ---: | ---: |
| Económico | Qwen2.5 0.5B Instruct | 290 MB | 945 MB |
| Intermedio | Qwen2.5 1.5B Instruct | 880 MB | 1.630 MB |
| Premium | Qwen2.5 3B Instruct | 1.750 MB | 2.505 MB |

Los tamaños corresponden a los repositorios de pesos. El volumen transferido depende de la caché y de los archivos solicitados por el runtime. El runtime y el programa compilado añaden datos. Los valores de memoria son los del catálogo oficial redondeados al MB para contexto de 4.096 tokens. Los niveles representan tres tamaños dentro de esta familia local. Su precisión para el caso de uso se debe evaluar por separado.

## Dependencias y trazabilidad

Se verificó que el módulo ESM publicado responde por HTTPS con CORS y tiene 6.822.309 bytes. Los tres binarios WebAssembly y una cabecera de un fragmento de pesos por modelo devolvieron HTTP 200 en la revisión técnica. Esa comprobación de disponibilidad no ejecuta una inferencia.

La implementación fija el módulo ESM de la distribución oficial @mlc-ai/web-llm 0.2.89 y los tres modelos MLC mediante revisiones inmutables de Hugging Face. Los programas compilados corresponden al catálogo v0_2_87/base, con revisión 146ed9cd4b4062e967b017fd2291f7106b50599f del repositorio de binarios de MLC. El Worker dedicado restringe las conexiones externas mediante su propia CSP. El sitio no obtiene una clave de API ni exige crearla para el motor local. El entorno del usuario necesita acceso HTTPS a los orígenes autorizados cuando falten archivos en caché.

- [Distribución del paquete de MLC](https://www.npmjs.com/package/@mlc-ai/web-llm/v/0.2.89)
- [Documentación del motor WebGPU](https://webllm.mlc.ai/docs/user/get_started.html)
- [Catálogo oficial con memoria GPU estimada](https://github.com/mlc-ai/web-llm/blob/main/src/config.ts)
- [Programa compilado de los modelos](https://github.com/mlc-ai/binary-mlc-llm-libs/tree/146ed9cd4b4062e967b017fd2291f7106b50599f/web-llm-models/v0_2_87/base)
- [Pesos Qwen2.5 0.5B](https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/tree/32ff081fe7e4dfe4ffb167b94c66fdf11e02b8ad)
- [Pesos Qwen2.5 1.5B](https://huggingface.co/mlc-ai/Qwen2.5-1.5B-Instruct-q4f16_1-MLC/tree/9bd564b064631febf14deadcac492efb761d60c3)
- [Pesos Qwen2.5 3B](https://huggingface.co/mlc-ai/Qwen2.5-3B-Instruct-q4f16_1-MLC/tree/7690aaaa46df36b1be0fe93b9c9abac0497eff6c)

## Evidencia y límites

Las pruebas automatizadas de tests/browser-llm.test.mjs inyectan adaptadores y un motor de prueba para comprobar clasificación de soporte, consentimiento, selección de modelo, límites y errores. Una ejecución del modelo con sus pesos y un adaptador WebGPU es la evidencia necesaria para atribuirle generación o rendimiento observado. La vista muestra la respuesta y sus métricas sólo cuando el motor la devuelve. Ante acceso al CDN bloqueado, memoria insuficiente o tiempos excedidos, informa el fallo y permite reintentar. La disponibilidad sin conexión depende de los elementos de caché del navegador.

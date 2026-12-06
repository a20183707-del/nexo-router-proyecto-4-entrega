# Informe del proyecto Nexo Router

**Proyecto 4 · Diseño de Infraestructura Escalable para LLMs · BSG Institute · Versión 4.1**

La mesa de ayuda necesita resolver definiciones y cálculos económicos, redactar contenido y reservar los modelos con más capacidad para las decisiones complejas. En 75 consultas inéditas, el enrutador calibrado de V4 acertó **54 niveles**, frente a 36 del semántico de V3. Los casos premium enviados al modelo económico bajaron de 19 a 4. Contra premium fijo, la política V4 ahorró un **8,02 %** de inferencia hipotética, obtuvo **14,75/100 de eficiencia** y pasó 15 de 27 controles de contenido frente a 16. Otra corrida con dos clasificadores adaptativos midió el efecto de cambiar de V3 a V4.

## Arquitectura y operación

El [diagrama completo](arquitectura.md) describe un Model Router desplegable como Worker en Sites o como servicio Node en Cloud Run. Cada consulta recibe un nivel económico, intermedio o premium. El clasificador calibrado combina vectores locales POTION de 48 dimensiones con señales de la instrucción y utiliza regresión logística de tres clases. La pérdida relativa de enviar premium al nivel económico es 5; al escalar económico a premium es 3. Estas penalizaciones expresan preferencias de routing. En un proveedor gestionado, esa recomendación actúa como capacidad mínima. El selector cotiza los modelos aptos usando las tarifas y los límites de tokens de cada uno. Tras elegir el menor costo previsto, verifica el tope de solicitud con el conteo del proveedor. Los umbrales y las políticas de modelo fijo siguen disponibles. [Método y matriz de pérdidas](../core/balanced/protocolo.md)

En modo automático, `/api/ask` resuelve primero la aritmética exacta, los cálculos de telecomunicaciones y el soporte cubierto por fuentes o plantillas. Las consultas restantes pueden llegar a Vertex AI, Ollama o a un motor del navegador con consentimiento de descarga. En una generación explícita se conserva la salida original. Para una pregunta de aritmética, solo una salida confirmada puede ingresar en la caché optativa. V3 había reutilizado la respuesta errónea «9» a «7 más 4». V4 devuelve 11 en automático y marca una respuesta explícita de 9 como incorrecta. [Expediente de la corrección](validacion-aritmetica-v4.md)

Con Qwen2.5 0.5B real, 28 solicitudes explícitas produjeron 17 inferencias y 11 aciertos de caché. La validación impidió guardar seis respuestas numéricas incorrectas. La muestra incluyó un primer cuarteto y seis cuartetos suplementarios. Ningún texto ambiguo apareció en ese conjunto; su exclusión se verificó en pruebas controladas. La aritmética automática devolvió 11 sin modelo. [Registro HTTP de V4](evidencia/cache-v4.json)

## Evaluación ciega del enrutamiento

El ajuste utilizó los bancos históricos de 24, 48 y 54 consultas, en total 126. Se congelaron coeficientes y código antes de presentar al motor las 75 consultas nuevas. La evaluación abarcó cinco dominios y 25 casos por nivel. Se comparó la predicción de ambas políticas sobre cada texto sin generar respuestas. Las etiquetas y las referencias fueron elaboradas con asistencia de IA y carecen de revisión humana independiente.

| Medida sobre 75 consultas | Semántico V3 | Calibrado V4 |
| --- | ---: | ---: |
| Aciertos y exactitud | 36/75 · 48,00 % | 54/75 · 72,00 % |
| Macro-F1, media con igual peso por clase | 45,81 % | 71,43 % |
| Premium correctamente identificado | 4/25 · 16 % | 15/25 · 60 % |
| Premium clasificado como económico | 19/25 · 76 % | 4/25 · 16 % |
| Económico clasificado como premium | 4/25 · 16 % | 4/25 · 16 % |

Entre los 36 cambios de ruta, V4 corrigió 23, perdió cinco aciertos y eligió un nivel diferente pero aún erróneo en ocho. El calibrado falló 21 casos, incluidos los cinco de extracción extensa. Acertó solo uno de ocho razonamientos breves. En las consultas económicas acertó 16/25, dos menos que V3. Estas cifras caracterizan el banco definido; la distribución del tráfico real y el costo de equivocarse pueden variar. [Protocolo, matrices y errores](evaluacion-ciega-v4.md) · [Registro por caso](evidencia/evaluacion-ciega-v4.json)

## Generación real con dos políticas

Se fijaron doce consultas diferentes, cuatro de cada tipo, con referencias y 27 controles. Se obtuvo una respuesta por política y consulta con Ollama local en CPU, modelos SmolLM2 135M, Qwen2.5 0.5B y Qwen2.5 1.5B. Se alternó el orden, la temperatura fue cero y se mantuvo una semilla. La caché de respuesta estuvo deshabilitada. El modelo se descargó de la memoria entre llamadas; el sistema operativo pudo conservar archivos en caché.

| Indicador sobre doce consultas por política | Semántico V3 | Calibrado V4 |
| --- | ---: | ---: |
| Respuestas / errores HTTP | 12 / 0 | 12 / 0 |
| Rutas correctas | 10/12 | 11/12 |
| Económico / intermedio / premium elegidos | 6 / 2 / 4 | 4 / 5 / 3 |
| Controles de contenido aprobados | 10/27 | 15/27 |
| ROUGE-L F1 medio, escala 0–100 | 17,72 | 21,39 |
| Tokens de entrada / salida | 934 / 648 | 912 / 676 |
| Latencia HTTP media | 2,398 s | 2,058 s |
| Escenario en USD por 1 000 | 0,532208 | 0,581604 |

Los nueve pares que usaron el mismo modelo produjeron texto idéntico. Al promover P05 y P08 al nivel intermedio, V4 retuvo el nombre y plazo de un aviso y tradujo un texto conservando las 06:10. En P12 bajó de premium a intermedio al evaluar la duración de una caída y ambos modelos fallaron controles. Las cuatro tareas de razonamiento de cada política alcanzaron el límite de 96 tokens. ROUGE-L mide coincidencia léxica con una referencia; los controles literales y las respuestas permiten inspeccionar su utilidad. [Respuestas y tokens](evidencia/experimento-politicas-v4.json) · [Reproducción y límites](experimento-politicas-v4.md)

## Ahorro y eficiencia frente al modelo premium

Veinticuatro inferencias nuevas compararon el clasificador calibrado de V4 contra la política que fuerza siempre premium. En las mismas doce consultas, el router acertó 11/12 niveles y registró 0,581604 USD por mil solicitudes, frente a 0,632333 USD con premium fijo. El ahorro de escenario fue 8,02 %. El **Routing Efficiency Score** del proyecto combina exactitud y ahorro positivo mediante una media armónica y dio **14,75/100**. Los modelos locales resolvieron 15/27 y 16/27 controles de contenido respectivamente. El aumento del 9,28 % de la comparación anterior utiliza al semántico V3 como base y responde a una pregunta distinta. [Cost Saving Report y costos por modelo](informe-finops.md) · [Evidencia de la corrida](evidencia/finops-premium-v4.json)

## Evaluación del router con un lote propio en 4.1

La vista **Evaluar mi lote** permite introducir consultas propias y probar si su distribución cambia la conveniencia de usar el router. La clasificación de hasta 100 filas se ejecuta en el navegador. La comparación generativa usa de 1 a 12 casos y ejecuta dos estrategias por caso. Requiere un servidor con tres modelos Ollama o un proveedor gestionado habilitado y un presupuesto explícito para las llamadas en vivo. El informe descargable identifica respuestas, errores, cancelaciones y pares con costo comparable. La etiqueta esperada y el texto de referencia son opcionales; se exponen los denominadores disponibles para cada métrica. [Abrir Evaluar mi lote](https://nexo-router-lab.renzo-1234.chatgpt.site/#lotes) · [Guía de uso](guia-usuario.md)

El ejemplo medido de 4.1 generó seis respuestas Ollama para tres consultas etiquetadas. Se completaron los tres pares con información de costo. La adaptativa acertó 3/3 niveles y premium fijo 1/3. El ahorro de escenario fue 50,77 % al aplicar las tarifas de catálogo a los tokens locales. Una sola consulta representó cada nivel. El 8,02 % del estudio V4, obtenido sobre doce casos, mantiene su propio corpus y sus registros. [Informe de tres pares](evidencia/lote-usuario-v41.json) · [Costo y denominadores](informe-finops.md)

## Infraestructura, seguridad y aceptación

| Componente | Entrega y alcance |
| --- | --- |
| Serving | API con tres niveles, un solo modelo por generación, presupuestos preventivos por consulta y modo de dispositivo con consentimiento. |
| Contenedor y CI | Imagen multi-stage, usuario de ejecución sin privilegios, CI de pruebas y escaneo, despliegue por digest e identidad federada. Cada candidato evaluado conserva su evidencia de versión. |
| Observabilidad | UUID, errores, latencia por clase, tokens y gasto estimado. Las cargas manuales de dos archivos GCP permiten contrastar solicitudes, modelos, revisión y tarifas en el navegador. |
| Google Cloud | La entrada `infra/ensayo-completo.sh` prepara, construye, despliega, ejecuta hasta seis generaciones con Vertex, recoge trazas y procura verificar la limpieza. El modo plan funciona sin red. |

Cada imagen candidata conserva un expediente con revisión de entrada, digest de manifiesto, arranque HTTP y resultados del escaneo. La versión de código y la posterior actualización de documentación se identifican por separado. [Expediente de la imagen 4.1](contenedor-v4.1.md) · [Expediente histórico de V4](contenedor-v4.md)

El ensayo local V4 fue secuencial y comparó políticas de clasificación. La prueba concurrente V3 acreditó tres modelos locales residentes y cuatro secuencias de emisión intercalada. La opción `--measure-scaling` permite añadir una prueba de escalado con carga sin modelo en una revisión temporal. La observación de réplicas y las latencias de Vertex requieren datos del servicio gestionado. Un paquete de otro entorno debe contrastarse con su revisión y sus registros originales. [Ensayo paralelo V3](experimento-paralelo.md) · [Aceptación gestionada](ensayo-gcp-v4.md) · [Visor de resultados](visor-gcp-v4.md)

## Documentación y alcance de la entrega

La matriz relaciona las doce exigencias del enunciado con código, fuentes y resultados. El expediente histórico de V3 conserva su propia evaluación, contenedor e hipótesis de costos. El catálogo y el consumo facturado se reconcilian en la cuenta que ejecuta la aceptación. [Guía de usuario](guia-usuario.md) · [Administración](guia-administrador.md) · [Informe FinOps](informe-finops.md) · [Matriz](matriz-entregables.md) · [Proyecto 4 del curso](https://github.com/arojaspa76/repo-diseno-infraestructura-escalable/blob/main/projects/Proyecto4_Cost_Optimized_LLM_Router.md)

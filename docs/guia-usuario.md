# Guía de usuario de Nexo Router

**Proyecto 4 · Versión 4.1**

Para probar el router, abra **Entregables → Probar la selección de modelo**. La prueba ejecuta el clasificador calibrado en el navegador y presenta el nivel sugerido antes de invocar un modelo. [Abrir la selección de modelo](https://nexo-router-lab.renzo-1234.chatgpt.site/#laboratorio/seleccion)

## Probar los tres niveles de capacidad

| Seleccione el ejemplo | Ruta recomendada con los umbrales iniciales |
| --- | --- |
| Definir DNS | Económico. Se pide una definición breve. |
| Redactar un aviso | Estándar. Se pide generar un texto para los clientes. |
| Comparar enlaces | Premium. Hay que evaluar riesgos y justificar una decisión bajo restricciones. |

En **Consulta para clasificar**, cambie el texto y pulse **Seleccionar nivel de modelo**. La tarjeta **Ruta recomendada** muestra el tipo, el nivel, el puntaje sobre 100 y los motivos. En modo de proveedor, ese nivel fija la capacidad mínima. La política adaptativa compara el costo máximo estimado de los candidatos aptos. **Usar esta consulta en el laboratorio** permite ejecutar la consulta. El modo automático puede resolver mediante una herramienta local o derivar la generación al motor disponible.

Pulse **Ver generaciones reales y costos**. En **FinOps V4 · router adaptativo frente a premium fijo** revise los cinco indicadores sobre doce consultas por política: exactitud de ruta (11/12 frente a 4/12), ahorro de escenario (8,02 %), latencia por tipo en su desplegable, throughput secuencial (0,446 frente a 0,313 solicitudes/s) y costo por mil (USD 0,581604 frente a USD 0,632333). En **Leer un par de respuestas reales de Ollama** contraste el texto generado y sus controles. La adaptativa aprobó 15/27 frente a 16/27 con premium fijo. [Abrir los cinco indicadores](https://nexo-router-lab.renzo-1234.chatgpt.site/#experimentos) · [Método y resultados](finops-premium-v4.md)

## Evaluar mi lote con consultas propias

Abra **Evaluar mi lote** y elija **Descargar CSV de ejemplo**, o empiece con **Usar lote de ejemplo**. Prepare un CSV UTF-8 de hasta 2 MiB, separado por comas o punto y coma. `id` y `consulta` son obligatorios. `nivel` es la etiqueta que considera correcta y `referencia` es un ejemplo de buena respuesta. Ambos son opcionales. Use un ID diferente por fila y encierre entre comillas cualquier celda que incluya el separador. [Abrir Evaluar mi lote](https://nexo-router-lab.renzo-1234.chatgpt.site/#lotes)

```csv
id,consulta,nivel,referencia
dns1,¿Qué significa DNS?,económico,Sistema de nombres de dominio.
aviso1,Redacta un aviso breve para la sede Sur.,estándar,
enlace1,Compara radio y fibra para dos sedes y justifica una opción.,premium,
```

1. Cargue su archivo, pulse **Revisar CSV** y corrija los errores indicados. **Clasificar sin costo** admite de 1 a 100 consultas y muestra en el navegador el nivel que recomendaría el router. Puede estudiar el acierto de routing en las filas que tengan etiqueta. Esta operación genera decisiones sin invocar modelos.
2. Para obtener textos reales, seleccione entre 1 y 12 consultas y un motor disponible. **Preparar plan de inferencia** muestra dos solicitudes por consulta: una adaptativa y otra con premium fijo. Con proveedor en vivo, indique el presupuesto total en USD y revise el tope por solicitud antes de pulsar **Confirmar y ejecutar**. Durante la ejecución se envía el texto al motor elegido. Ollama se ejecuta en el servidor habilitado por el administrador.
3. Puede cancelar durante la ejecución. El informe conserva lo ya observado e identifica solicitudes omitidas, errores o cancelaciones. Un indicador sin observaciones figura como desconocido. El ahorro se calcula con los pares completos que tengan costo comparable; si solo finalizó una estrategia, ese caso queda fuera del cálculo. ROUGE-L requiere respuesta y referencia. Compare siempre el numerador y el número de casos elegibles.
4. **Descargar CSV** y **Descargar JSON** conservan la evaluación. **Abrir informe JSON** permite revisar una ejecución anterior sin repetirla. **Abrir ejemplo medido** muestra el expediente local incluido. Una importación comprueba la coherencia de los registros aportados. Para comprobar su origen, conserve también los UUID y los registros del servidor. Los archivos exportados pueden incluir las consultas, referencias y respuestas.

En el **ejemplo medido** se completaron tres pares de Ollama. El enrutador acertó los tres niveles y el costo de escenario de esos tres casos fue USD 0,0032845, frente a USD 0,0066720 si se fuerza premium. El archivo contiene los textos y recibos de esa corrida. [Descargar el informe medido](evidencia/lote-usuario-v41.json)

Para generar una respuesta individual con CPU o GPU del navegador, pulse **Probar en dispositivo** en la fila y confirme allí la descarga y generación. Esa respuesta va al historial del Laboratorio. El lote conserva sus filas y las métricas emparejadas siguen dependiendo de las dos estrategias ejecutadas con el mismo motor de servidor.

## Resolver tareas sin invocar al modelo

| Escriba o elija | Qué comprobar |
| --- | --- |
| Calcular 7 más 4 | En Automática devuelve 11 y cero llamadas al proveedor. También admite paréntesis y decimales. |
| ¿Qué es el jitter en una red? | El glosario explica la variación del retardo entre paquetes e identifica RFC 3393 como fuente. |
| Redacta un aviso de mantenimiento: el jueves de 10 a 11 se interrumpirá el acceso a Internet. | El aviso conserva el día, la ventana y el servicio. Si quita las horas, se le solicitan. |
| ¿Cuánto tiempo tarda en transferir 1,5 GB a 100 Mbps con una eficiencia del 80 %? | La herramienta de telecomunicaciones calcula 150 segundos a una tasa útil de 80 Mbps. |

En el modo automático, las solicitudes fuera de las herramientas anteriores pasan al motor disponible. El glosario admite DNS, DHCPv4, BGP, RTT, latencia de ida, jitter y pérdida de paquetes. La calculadora conserva las fracciones exactas y se abstiene de interpretar textos que mezclan fechas, unidades o problemas de sistemas con signos aritméticos. [Alcance del soporte](soporte-verificado.md) · [Aritmética y formatos](validacion-aritmetica-v4.md)

## Elegir clasificador y modelo

**Semántico calibrado** es el método inicial. En **Ajustes del clasificador**, compárelo con **Embeddings semánticos**. Este último pondera el perjuicio de asignar un nivel insuficiente y el de escalar una consulta sencilla. En una misma consulta puede revisar el nivel recomendado y el finalmente elegido. Con estrategia adaptativa los umbrales iniciales son 35 y 70. Una estrategia fija sirve para observar qué haría el mismo nivel con todas las consultas. Para comprobar aciertos posteriormente, seleccione un **Nivel esperado para evaluación** antes de ejecutar.

Si necesita generación libre, pruebe «Escribe una analogía para explicar la fibra óptica a un escolar». En **Dispositivo**, confirme modelo, tamaño y memoria antes de aceptar la descarga. CPU usa Transformers.js/WASM SIMD y ofrece hasta 96 tokens nuevos; el nivel económico requiere 182 MB de pesos más los archivos del motor. GPU usa WebLLM y requiere WebGPU con `shader-f16`. Puede cancelar y liberar el modelo. El servidor Node también admite Ollama local. El modo **Proveedor en vivo** requiere que el administrador haya configurado un proveedor y conlleva posibles cargos. [CPU](inferencia-cpu.md) · [GPU](inferencia-navegador.md) · [Ollama](ollama.md)

## Revisar una respuesta y su caché

Si compara con un modelo explícito, conserve el texto generado y revise el indicador de verificación. Para «7 más 4», **Resultado comprobado** corresponde a una respuesta inequívoca de 11. Si el modelo contesta «9», verá **Resultado incorrecto**. Una respuesta ambigua queda **sin verificar**. En las consultas aritméticas, ambas últimas situaciones impiden guardar la salida en caché. La reutilización se activa con la casilla de cinco minutos y solo opera sobre respuestas elegibles dentro de la misma sesión e instancia. [Validación aritmética](validacion-aritmetica-v4.md)

## Consultar experimentos y entregables

- **Experimentos.** En 75 consultas inéditas el calibrado acertó 54 rutas. En un ensayo diferente, con doce consultas generadas bajo dos políticas, obtuvo 11 rutas correctas y 15 de 27 comprobaciones de contenido. Descargue el detalle de casos para comparar aciertos y errores. [Banco ciego](evaluacion-ciega-v4.md) · [Respuestas locales](experimento-politicas-v4.md)
- **FinOps.** Cambie volumen, tokens y porcentajes de niveles para proyectar un presupuesto. Compare el resultado con el informe de las 24 generaciones locales y revise qué tarifas se aplicaron. [Informe FinOps](informe-finops.md)
- **Observabilidad.** Inspeccione latencia, modelo, errores y exactitud de las solicitudes etiquetadas. La exportación JSONL conserva los metadatos de la pestaña. [Indicadores](observabilidad.md)
- **Entregables.** Descargue el código, las guías, la matriz y la evidencia. Si dispone de `acceptance.json` y `logs.json` del ensayo GCP, use **Verificar mi ensayo de Google Cloud**. Los archivos se leen localmente. El visor comunica cualquier inconsistencia y no requiere acceso a su cuenta de Google. [Visor GCP](visor-gcp-v4.md)

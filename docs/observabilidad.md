# Observabilidad del router

La vista **Observabilidad** usa los resultados y errores de las consultas efectuadas en la pestaña. Una pestaña sin actividad muestra el estado vacío. Se conservan los últimos 200 eventos de esa sesión y la exportación JSONL contiene únicamente metadatos técnicos seleccionados. Incluye UUID cuando existe. El texto de la consulta, la respuesta, las credenciales, las cabeceras y los mensajes libres de error se excluyen. Un nombre de modelo configurado por el administrador debe identificar el modelo y no contener datos personales.

## Indicadores

| Indicador | Cómo se calcula |
| --- | --- |
| Solicitudes por modelo | Eventos únicos por UUID, agrupados por modo y modelo. Los errores sin modelo quedan en el grupo sin identificar. Dos líneas históricas sin UUID se contabilizan como dos registros. |
| Errores | Cantidad de eventos de error, agrupada por código. Para el porcentaje, el denominador son todas las solicitudes únicas medidas. |
| Latencia | Media aritmética en milisegundos y número de muestras. Se informan por separado el reloj del cliente y el del servidor. Cada media incluye solo valores conocidos y puede incluir intentos fallidos. |
| Costos | Media y suma de los importes conocidos por modo. La estimación de catálogo usa tokens del proveedor y las tarifas configuradas. La simulación utiliza el cálculo de la demo. La inferencia local, el soporte local y los errores sin costo medido muestran un valor desconocido. Un cero explícito y legítimo en un modo con importes conocidos sí entra en el denominador. |
| Acierto de ruta | Solicitudes completadas que coinciden con la etiqueta esperada / solicitudes completadas con nivel seleccionado y etiqueta esperada explícita. Se muestran aciertos y tamaño de muestra. Con cero etiquetas evaluables, el indicador queda sin valor. |

En **Etiquetas de evaluación**, asigna o retira el nivel esperado para un evento de la sesión. El origen de una etiqueta importa para interpretar su calidad: una evaluación posterior que ya muestra el nivel seleccionado puede introducir sesgo. Para una evaluación ciega, combina los resultados con etiquetas predefinidas por UUID o envía el campo opcional `expectedTier` en la solicitud de la API. El enrutador trata ese campo como metadato de evaluación. La edición de una etiqueta en la pestaña queda en la sesión y su exportación.

## Agregación de trazas

```sh
node scripts/observabilidad.mjs nexo-eventos-sesion.jsonl
node scripts/observabilidad.mjs registros-cloud-run.json > indicadores.json
```

También se puede proporcionar JSONL de Node por la entrada estándar. La herramienta admite eventos JSON estructurados de la API (`route`, `route_error`), la envoltura `jsonPayload` de Cloud Logging y el array JSON de una consulta de Google Cloud CLI. Cada ejecución admite hasta 8 MiB y 10 000 registros. El informe muestra el número de líneas malformadas, registros ajenos y UUID repetidos. Los valores ausentes de trazas antiguas quedan desconocidos. Al combinar dos representaciones de un mismo UUID, la traza de servidor tiene prioridad, se recupera la latencia del cliente cuando existe y las etiquetas contradictorias se excluyen del cálculo de acierto. El resumen contiene métricas agregadas y no incluye el texto crudo de la entrada.

## Registros de Cloud Run

Con permisos de lectura sobre el proyecto elegido y Google Cloud CLI autenticado, este comando consulta la última hora, con un máximo de 2 000 registros del servicio, y genera las métricas. Los resultados corresponden a la ventana y límite utilizados. Se requieren registros reales de una revisión desplegada para documentar resultados en GCP.

```sh
GCP_PROJECT=mi-proyecto GCP_REGION=us-central1 CLOUD_RUN_SERVICE=nexo-router \
  sh infra/observabilidad/resumen-cloud-run.sh > indicadores-gcp.json
```

Las consultas para examinar registros concretos se encuentran en [consultas de Logs Explorer](../infra/observabilidad/consultas-logs-explorer.txt). Para métricas de infraestructura, incluidas las instancias y arranques, utiliza la [prueba de escalado](prueba-escalado.md). Fuentes oficiales: [Google Cloud CLI, logging read](https://docs.cloud.google.com/sdk/gcloud/reference/logging/read) y [registros de Cloud Run](https://docs.cloud.google.com/run/docs/logging).

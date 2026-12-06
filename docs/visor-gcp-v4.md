# Revisar el ensayo GCP en el sitio

En **Entregables → Verificar mi ensayo de Google Cloud**, abre `acceptance.json` y `logs.json` del paquete producido por el [ensayo de Cloud Shell](ensayo-gcp-v4.md). El navegador lee los archivos en memoria. La revisión funciona sin credenciales de Google y no realiza llamadas al proveedor.

Se exigen dos estrategias sobre los mismos tres casos, tres modelos identificados en el catálogo, seis identificadores únicos con tokens reportados y una traza correspondiente por solicitud. Se contrastan modelo, nivel, revisión, tiempo, tokens y costo. Los precios se recalculan usando entrada regular, entrada cacheada y salida. La tabla muestra el costo estimado por mil, las solicitudes por segundo y la latencia por tipo de consulta. Una clasificación equivocada se refleja en la exactitud aunque las seis trazas sean coherentes.

El visor requiere la exportación ampliada de V4 que contiene modo y proveedor en cada traza. Un informe parcial o una exportación sin los campos requeridos muestra el motivo por el que no pudo comprobarse. Los archivos pueden ser preparados por cualquier persona: el cruce establece coherencia interna. El docente puede contrastar revisión, registros y facturación directamente en la cuenta del proyecto.

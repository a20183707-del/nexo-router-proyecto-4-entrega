# Verificación del contenedor 4.1.0

**Resultado.** Dos construcciones independientes del candidato 4.1.0 produjeron el mismo manifiesto OCI. El escaneo identificó 19 paquetes Alpine y 1 paquete Node. Trivy informó 0 coincidencias de vulnerabilidades conocidas en esas categorías. La portada, el estado del servicio y una consulta demo respondieron HTTP 200 desde la imagen reconstruida, con usuario `node` y UID 1000. [Registro estructurado](evidencia/contenedor-oci-v4.1.json)

| Identificador | Valor |
|---|---|
| Revisión de entrada | `af154db5e5339f225aeb7306dc89d8c424832572` |
| Manifiesto linux/amd64 en ambas construcciones | `sha256:ef7ff17b236b2441e412fd7aea81f0f0d00c60aa661d8dfa47526597cfab6ad4` |
| Configuración leída también por Trivy | `sha256:c4ef0f0d1a32080e3bf93cb98cd0c17824e85ead7b5d6cdf799a7791f03f8c0b` |
| Base oficial, manifiesto por plataforma | `sha256:12f54cafa58d0e96554ae05871e29663ff7241836377dc9a7916449b8adb062c` |
| Sistema y runtime efectivos | Alpine 3.24.4, Node v22.23.5 |

## Descargar la imagen comprobada

[Imagen OCI 4.1 para Linux AMD64, 84 MB](https://chatgpt.com/library?file_id=libfile_fde3_f-8f211cc7c1b88191b5772b4cac1a39c4_0bf86ffdea508191a710b9fc359e17a0&account_id=personal)

El TAR contiene cinco capas. Su SHA-256 es `27aebf201906f340f713e752366afab3cc83f5de8b6e0aa86b0cc1d96f2709f0`.

```sh
sha256sum Nexo_Router_V4_1_OCI_linux_amd64.tar
podman load -i Nexo_Router_V4_1_OCI_linux_amd64.tar
podman run --rm -p 127.0.0.1:8080:8080 nexo-router:audited
```

## Qué se ejecutó

1. Se extrajo el mismo commit a dos árboles nuevos. Cada ejecución verificó por SHA-256 el manifiesto, la configuración y las cuatro capas oficiales de Node 22-Alpine, construyó la aplicación dentro de esa base, aplicó los APK de seguridad verificados y generó la capa runtime. Los inventarios de fuentes y de archivos resultantes coincidieron.
2. El entorno Alpine registró 211 pruebas, con 199 aprobadas, 12 omitidas y 0 fallos. Once pruebas necesitan Bash y utilidades de Cloud Shell. La duodécima ejecuta un recorrido optativo del DOM con un servidor Ollama real. Los archivos `tests.tap` producidos por el ensamblador conservan cada motivo.
3. La prueba HTTP arrancó el entrypoint oficial y el servidor Nexo bajo Bubblewrap, en un sistema de archivos reconstruido de las capas. La inferencia gestionada figuró como desactivada. El escaneo sin red leyó el OCI Image Layout y comprobó el digest de configuración. Trivy 0.76.2 utilizó la base de avisos del 25 de noviembre de 2026 a las 01:10 UTC, con resultados críticos/altos/medios/bajos de **0/0/0/0**. Las vulnerabilidades sin severidad clasificada fueron 0.
4. La prueba de la imagen cubre la base y las bibliotecas detectadas con esa base de avisos. La auditoría del código, la ejecución del Dockerfile por un constructor estándar y la evidencia de GCP tienen métodos independientes. La guía de [Cloud Shell](ensayo-gcp-v4.md) permite completar el ensayo real con Docker, Cloud Run y Vertex AI desde un proyecto autorizado.

[Informe original de Trivy de este candidato](evidencia/trivy-candidato-v4.1.json) · [Expediente histórico de V4](contenedor-v4.md)

## Reproducir la medición

En Linux x86-64, con el checkout de la revisión indicada, utilice un directorio de salida nuevo y siga los [requisitos y método de ensamblado](contenedor-v3.md). La base de avisos fijada permite reproducir la comparación histórica. Antes de publicar conviene escanear también con la base vigente.

```bash
salida=$(mktemp -d)
python3 scripts/imagen-oci.py --revision af154db5e5339f225aeb7306dc89d8c424832572 --cache "$salida/cache" --output "$salida/v4"
bash scripts/escanear-oci.sh "$salida/v4/layout" "$salida/cache" "$salida/trivy.json"
```

Si se parte del ZIP de la entrega, use `--source-tree` sobre una extracción limpia y conserve el digest generado para ese árbol. El candidato ya contenía el código, las pruebas y los módulos de 4.1.0, incluidos los lotes de usuario. Este informe y el JSON definitivo de la medición se incorporaron después del escaneo. Al integrarse esos archivos en el ZIP que sirve la aplicación, una construcción posterior puede generar un digest diferente.

La distribución final añade el informe de escaneo y una prueba de regresión de concurrencia y recibos duplicados. El código ejecutable del router corresponde al candidato indicado arriba.

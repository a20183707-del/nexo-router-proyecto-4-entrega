# Verificación del contenedor V4

**Resultado.** Dos construcciones independientes del candidato V4 produjeron el mismo manifiesto OCI. El escaneo identificó 19 paquetes Alpine y 1 paquete Node. Trivy informó 0 coincidencias de vulnerabilidades conocidas en esas categorías. La portada, el estado del servicio y una consulta demo respondieron HTTP 200 desde la imagen reconstruida, con usuario `node` y UID 1000. [Registro estructurado](evidencia/contenedor-oci-v4.json)

| Identificador | Valor |
|---|---|
| Revisión de entrada | `34af67f7a9405fa42a2b9d4714946e401686d109` |
| Manifiesto linux/amd64 en ambas construcciones | `sha256:31594024afcf9dda5ba0999d76cc6ffc830ae6982e0942117587ed2c27d5a0e5` |
| Configuración leída también por Trivy | `sha256:a9ddcc9587f511474e3b762c5b9565201222dc22197fbb93ad54d553516bf25a` |
| Base oficial, manifiesto por plataforma | `sha256:12f54cafa58d0e96554ae05871e29663ff7241836377dc9a7916449b8adb062c` |
| Sistema y runtime efectivos | Alpine 3.24.4, Node v22.23.5 |

## Descargar y comprobar la imagen

[Imagen OCI V4 para Linux AMD64, 77,1 MB](https://chatgpt.com/library?file_id=libfile_fde3_f-089d28795d708191b17be6d256056a39_0bf86ffdea508191a710b9fc359e17a0&account_id=personal) · [Salida completa de Trivy](evidencia/trivy-candidato-v4.json)

El archivo TAR tiene SHA-256 `01fbe76fe2eda2a8374c52fadc03783459cca4c63079512f1fb8c3d1ab76fb1a`. Contiene el índice OCI, la configuración y cinco capas verificadas. Puedes importarlo con Podman.

```sh
sha256sum Nexo_Router_V4_OCI_linux_amd64.tar
podman load -i Nexo_Router_V4_OCI_linux_amd64.tar
podman run --rm -p 127.0.0.1:8080:8080 nexo-router:audited
```

## Qué se ejecutó

1. Se extrajo el mismo commit a dos árboles nuevos. Cada ejecución verificó por SHA-256 el manifiesto, la configuración y las cuatro capas oficiales de Node 22-Alpine, construyó la aplicación dentro de esa base, aplicó los APK de seguridad verificados y generó la capa runtime. Los inventarios de fuentes y de archivos resultantes coincidieron.
2. El entorno Alpine registró 189 pruebas, con 178 aprobadas, 11 omitidas y 0 fallos. El grupo de pruebas omitidas necesita Bash y utilidades de Cloud Shell. Los archivos `tests.tap` producidos por el ensamblador conservan cada motivo.
3. La prueba HTTP arrancó el entrypoint oficial y el servidor Nexo bajo Bubblewrap, en un sistema de archivos reconstruido de las capas. La inferencia gestionada figuró como desactivada. El escaneo sin red leyó el OCI Image Layout y comprobó el digest de configuración. Trivy 0.76.2 utilizó la base de avisos del 25 de noviembre de 2026 a las 01:10 UTC, con resultados críticos/altos/medios/bajos de **0/0/0/0**. Las vulnerabilidades sin severidad clasificada fueron 0.
4. La prueba de la imagen cubre la base y las bibliotecas detectadas con esa base de avisos. La auditoría del código, la ejecución del Dockerfile por un constructor estándar y la evidencia de GCP tienen métodos independientes. La guía de [Cloud Shell](ensayo-gcp-v4.md) permite completar el ensayo real con Docker, Cloud Run y Vertex AI desde un proyecto autorizado.

## Reproducir la medición

En Linux x86-64, con el checkout de la revisión indicada, utilice un directorio de salida nuevo y siga los [requisitos y método de ensamblado](contenedor-v3.md). La base de avisos fijada permite reproducir la comparación histórica. Antes de publicar conviene escanear también con la base vigente.

```bash
salida=$(mktemp -d)
python3 scripts/imagen-oci.py --revision 34af67f7a9405fa42a2b9d4714946e401686d109 --cache "$salida/cache" --output "$salida/v4"
bash scripts/escanear-oci.sh "$salida/v4/layout" "$salida/cache" "$salida/trivy.json"
```

Si se parte del ZIP de la entrega, use `--source-tree` sobre una extracción limpia y conserve el digest generado para ese árbol. El candidato ya contenía el código, las pruebas y los módulos de V4. Este informe y el JSON definitivo de la medición se incorporaron después del escaneo. Al integrarse esos archivos en el ZIP que sirve la aplicación, una construcción posterior puede generar un digest diferente.

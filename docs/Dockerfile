# =============================================================================
# cak-docs — sitio de los manuales del producto (MkDocs Material)
#
# La imagen oficial más el plugin de impresión: agrega al sitio una página por
# documento con todo su contenido concatenado, que el lector manda a PDF desde
# el navegador. Se imprime desde el navegador a propósito: los diagramas los
# dibuja JavaScript (mermaid), así que un generador de PDF sin navegador los
# dejaría en blanco.
#
# La imagen corre como el uid del host (user: en el compose), por eso el plugin
# se instala acá, en build y como root: dentro del container no hay permisos
# para instalar nada.
#
# DOS AJUSTES AL PLUGIN, porque lo usamos seis veces —una por documento— y está
# pensado para usarse una sola:
#   1. declara que admite varias instancias; sin esto MkDocs avisa una vez por
#      instancia y el build estricto aborta;
#   2. desactiva su chequeo de "tengo que ser el último plugin", que con varias
#      instancias no puede cumplirse para todas y produce el mismo aborto.
# La versión queda fija: los dos ajustes valen para ella, y el build de la imagen
# falla si el código del plugin dejó de coincidir. (Mismo patrón que MTF.)
# =============================================================================
FROM squidfunk/mkdocs-material:9.6

# Multilingüe: mkdocs-static-i18n sirve el contenido por locale (es/en/fr/pt/zh/ja) con
# un selector de idioma, igual que la consola. El contenido traducido vive en archivos
# `<pagina>.<locale>.md`; el español (default) queda en el nombre base.
RUN pip install --no-cache-dir mkdocs-static-i18n==1.3.0

RUN pip install --no-cache-dir mkdocs-print-site-plugin==2.9 \
 && P="$(python -c 'import inspect, os, mkdocs_print_site_plugin as m; print(os.path.dirname(inspect.getfile(m)))')" \
 && grep -q '^class PrintSitePlugin(BasePlugin):' "$P/plugin.py" \
 && grep -q 'print_site_position = \[\*dict(plugins)\].index("print-site")' "$P/plugin.py" \
 && sed -i 's/^class PrintSitePlugin(BasePlugin):/class PrintSitePlugin(BasePlugin):\n    supports_multiple_instances = True/' "$P/plugin.py" \
 && sed -i 's/print_site_position = \[\*dict(plugins)\].index("print-site")/print_site_position = len(plugins) - 1/' "$P/plugin.py" \
 && python -c 'import mkdocs_print_site_plugin'

WORKDIR /docs
EXPOSE 8000

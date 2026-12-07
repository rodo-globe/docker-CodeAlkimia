"""MkDocs hook of the site builder: raw HTML written in a page is not markup.

The pages are generated from the code of a client, and the generator already
escapes every string it writes. This is the second barrier: Python-Markdown is
told not to recognise HTML at all, so a tag that reached a page by any path is
shown as text instead of becoming part of the site.
"""

from markdown.extensions import Extension


class NoRawHtml(Extension):
    def extendMarkdown(self, md):
        md.preprocessors.deregister("html_block")
        md.inlinePatterns.deregister("html")


def on_config(config):
    config["markdown_extensions"].append(NoRawHtml())
    return config

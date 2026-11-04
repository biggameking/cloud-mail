export const BOOK_TO_SKILL_PROVIDER_ID = 'provider:virgiliojr94.book-to-skill';
export const BOOK_TO_SKILL_REPOSITORY = 'virgiliojr94/book-to-skill';
export const BOOK_TO_SKILL_COMMIT = '9c207f870adebe20ade4f7d2f11bc3d759c2fd88';
export const BOOK_TO_SKILL_TREE_SHA = 'e237e963e43292f1fed6b6e00bc4b0ff4f39f8e3';
export const BOOK_TO_SKILL_VERSION = '1.4.0';
export const BOOK_TO_SKILL_ENTRYPOINT = 'scripts/extract.py';
export const BOOK_TO_SKILL_OUTPUT_TEXT = 'full_text.txt';
export const BOOK_TO_SKILL_OUTPUT_META = 'metadata.json';

export const BOOK_TO_SKILL_CRITICAL_BLOBS = Object.freeze({
  'pyproject.toml': '8fac3e96e443fc16a48990fcc68f2ea975c4d39e',
  'LICENSE.md': 'b000bdffeaa2b2576273fbf2c9b848b34859ceae',
  'SECURITY.md': '3489896a5d4c3f8ab73a611e9d78b5cccc03e701',
  'SECURITY-NOTICE.md': '54bb42d3cd0a0fba90a8b051e3299411133970ab',
  'scripts/extract.py': '74587bf40f0ddfb55d2773c85c5a042c6d9079ae',
  'book_to_skill/__init__.py': 'd770d75e83d2d9ac169f0508ca2e3f9d8e9a1144',
  'book_to_skill/__main__.py': '42140f4c78cc45444568b31e3ff6beb57cb25637',
  'book_to_skill/cli.py': '439bb8d1f7352e53eb151afd77a16ab7d3b7797d',
  'book_to_skill/config.py': 'b33130ff1135c33c28a39bdc3c8eb3afb9f3cb1e',
  'book_to_skill/dependencies.py': 'a4c9bd4b425af5d0df2c55f9c1c372a2faba338d',
  'book_to_skill/exceptions.py': '14a3f555900954e75409115a3cfb4f0eb34f4640',
  'book_to_skill/sanitize.py': '380f926450c0aa3c3d3884cab71cde2cbdb32e49',
  'book_to_skill/utils.py': '89442d407ed9dbb6b1c87f6360781222ce3a2416',
  'book_to_skill/parsers/__init__.py': 'a07ec637c792e18863d86fc5b1aaab465d2b283c',
  'book_to_skill/parsers/calibre.py': 'e02b3d8c094fbac397e3fa1795447f156b5440a7',
  'book_to_skill/parsers/docx.py': '49f29626a3381b6bde97c635c8248f38a36ed2f7',
  'book_to_skill/parsers/epub.py': '9031094a9eb7aa92991d7c7c78dbb5b14fb338c5',
  'book_to_skill/parsers/html.py': 'a4d397a00662c293110a701bdbfe3496b2a61f0d',
  'book_to_skill/parsers/pdf.py': '8708bc5b700b563a4817d27fb24ed51a392bd9cd',
  'book_to_skill/parsers/rtf.py': 'c64215dd73c5f527e9dba69e54f1066fe9222957',
  'book_to_skill/parsers/text.py': '4055c5a35c1f4c77cd1025823406d3d05547b665',
});

export const BOOK_TO_SKILL_CRITICAL_PATHS = Object.freeze(
  Object.keys(BOOK_TO_SKILL_CRITICAL_BLOBS),
);

export const BOOK_TO_SKILL_SUPPORTED_EXTENSIONS = Object.freeze(new Set([
  '.pdf', '.epub', '.docx', '.rtf',
  '.txt', '.text', '.md', '.markdown', '.rst', '.adoc', '.asciidoc',
  '.html', '.htm', '.xhtml',
  '.mobi', '.azw', '.azw3',
]));

export const BOOK_TO_SKILL_INHERITED_ENVIRONMENT = Object.freeze([
  'PATH',
  'SYSTEMROOT',
  'WINDIR',
  'TMPDIR',
  'TEMP',
  'TMP',
]);

export const BOOK_TO_SKILL_UNSET_ENVIRONMENT = Object.freeze([
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'PIP_INDEX_URL',
  'PIP_EXTRA_INDEX_URL',
  'PIP_TRUSTED_HOST',
  'PYTHONPATH',
]);

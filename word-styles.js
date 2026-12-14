'use strict';

/**
 * Стили для вставки в Microsoft Word (работает при открытии index.html с диска по file://).
 *
 * Как редактировать:
 * - Пишите здесь обычный CSS.
 * - Правила применяются сверху вниз: нижние правила переопределяют верхние для одного и того же свойства.
 * - Эти стили применяются ТОЛЬКО при копировании в Word и не меняют внешний вид страницы в браузере.
 */
window.WORD_EXPORT_CSS = `
p.MsoNormal, div.MsoNormal {
    font-family: 'Times New Roman', serif;
    font-size: 14pt;
    line-height: 150%;
    color: #000000;
}

.mso-normal {
    font-family: 'Times New Roman', serif;
    font-size: 14pt;
    line-height: 150%;
    text-indent: 1.25cm;
    margin: 0 0 6pt 0;
    color: #000000;
}

.mso-heading {
    font-family: 'Times New Roman', serif;
    font-size: 14pt;
    line-height: 150%;
    text-align: center;
    margin: 12pt 0 6pt 0;
    color: #000000;
}

.chapter-heading {
    font-family: 'Times New Roman', serif;
    font-size: 14pt;
    font-weight: bold;
    text-align: center;
    margin: 12pt 0;
    color: #000000;
}

.subchapter-heading, .subchapter-heading-0 {
    font-family: 'Times New Roman', serif;
    font-size: 14pt;
    font-weight: bold;
    text-align: left;
    text-indent: 1.25cm;
    margin: 10pt 0 6pt 0;
    color: #000000;
}

/* Абзац с выносной формулой */
.word-formula-block {
    font-family: 'Times New Roman', serif;
    font-size: 14pt;
    line-height: 150%;
    text-align: left;
    text-indent: 0;
    margin: 6pt 0;
    margin-left: 1.25cm;
    color: #000000;
}

.mso-heading .word-formula-block,
.word-formula-block.formula-center {
    text-align: center;
    text-indent: 0;
    margin-left: 0;
}

.word-formula-block.formula-left {
    text-align: left;
    text-indent: 0;
    margin-left: 0;
}

.word-formula-block.formula-indent {
    text-align: left;
    text-indent: 0;
    margin-left: 1.25cm;
}

.word-formula-block.formula-right {
    text-align: right;
    text-indent: 0;
    margin-left: 0;
}

table {
    border-collapse: collapse;
    font-family: 'Times New Roman', serif;
    font-size: 14pt;
    margin: 6pt auto;
}

td, th {
    text-align: center;
    font-family: 'Times New Roman', serif;
    font-size: 14pt;
}

ul {
    font-family: 'Times New Roman', serif;
    font-size: 14pt;
    color: #000000;
}

li {
    font-family: 'Times New Roman', serif;
    font-size: 14pt;
    color: #000000;
}

/* Примеры дополнительных правил (раскомментируйте при необходимости):
th {
    background-color: #f0f0f0;
    font-weight: bold;
}

.caption {
    font-weight: bold;
    text-align: center;
    margin: 10pt 0 4pt 0;
}
*/
`;

'use strict';

(function () {
    const OMML_NS = 'http://schemas.microsoft.com/office/2004/12/omml';
    let renderQueue = Promise.resolve();
    let mathJaxReady = false;
    let cachedCssText = null;
    let cachedCssRules = [];
    let warnedMissingCss = false;

    function escapeXml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    function cleanMathText(str) {
        return String(str).replace(/[\u2061\u2062\u2063\u200B]/g, '');
    }

    function convertMathMLNode(node) {
        if (!node || node.nodeType !== 1) return '';

        const tag = node.localName;
        const children = Array.from(node.children);
        const convChildren = () => children.map(convertMathMLNode).join('');

        switch (tag) {
            case 'math':
                return `<m:oMath xmlns:m="${OMML_NS}">${convChildren()}</m:oMath>`;

            case 'mrow':
            case 'mstyle':
            case 'mpadded':
            case 'menclose':
            case 'mphantom':
                return convChildren();

            case 'semantics': {
                const first = children.find(
                    el => el.localName !== 'annotation' && el.localName !== 'annotation-xml'
                );
                return first ? convertMathMLNode(first) : '';
            }

            case 'annotation':
            case 'annotation-xml':
                return '';

            case 'mfrac': {
                const num = children[0] ? convertMathMLNode(children[0]) : '<m:r><m:t></m:t></m:r>';
                const den = children[1] ? convertMathMLNode(children[1]) : '<m:r><m:t></m:t></m:r>';
                return `<m:f><m:num>${num}</m:num><m:den>${den}</m:den></m:f>`;
            }

            case 'msqrt':
                return `<m:rad><m:radPr><m:degHide m:val="on"/></m:radPr><m:deg/><m:e>${convChildren()}</m:e></m:rad>`;

            case 'mroot': {
                const base = children[0] ? convertMathMLNode(children[0]) : '';
                const deg = children[1] ? convertMathMLNode(children[1]) : '';
                return `<m:rad><m:radPr><m:degHide m:val="off"/></m:radPr><m:deg>${deg}</m:deg><m:e>${base}</m:e></m:rad>`;
            }

            case 'msub': {
                const base = children[0] ? convertMathMLNode(children[0]) : '';
                const sub = children[1] ? convertMathMLNode(children[1]) : '';
                return `<m:sSub><m:e>${base}</m:e><m:sub>${sub}</m:sub></m:sSub>`;
            }

            case 'msup': {
                const base = children[0] ? convertMathMLNode(children[0]) : '';
                const sup = children[1] ? convertMathMLNode(children[1]) : '';
                return `<m:sSup><m:e>${base}</m:e><m:sup>${sup}</m:sup></m:sSup>`;
            }

            case 'msubsup': {
                const base = children[0] ? convertMathMLNode(children[0]) : '';
                const sub = children[1] ? convertMathMLNode(children[1]) : '';
                const sup = children[2] ? convertMathMLNode(children[2]) : '';
                return `<m:sSubSup><m:e>${base}</m:e><m:sub>${sub}</m:sub><m:sup>${sup}</m:sup></m:sSubSup>`;
            }

            case 'munder': {
                const base = children[0] ? convertMathMLNode(children[0]) : '';
                const lim = children[1] ? convertMathMLNode(children[1]) : '';
                return `<m:limLow><m:e>${base}</m:e><m:lim>${lim}</m:lim></m:limLow>`;
            }

            case 'mover': {
                const base = children[0] ? convertMathMLNode(children[0]) : '';
                const lim = children[1] ? convertMathMLNode(children[1]) : '';
                return `<m:limUpp><m:e>${base}</m:e><m:lim>${lim}</m:lim></m:limUpp>`;
            }

            case 'munderover': {
                const base = children[0] ? convertMathMLNode(children[0]) : '';
                const sub = children[1] ? convertMathMLNode(children[1]) : '';
                const sup = children[2] ? convertMathMLNode(children[2]) : '';
                return `<m:limUpp><m:e><m:limLow><m:e>${base}</m:e><m:lim>${sub}</m:lim></m:limLow></m:e><m:lim>${sup}</m:lim></m:limUpp>`;
            }

            case 'mfenced': {
                const open = node.getAttribute('open') ?? '(';
                const close = node.getAttribute('close') ?? ')';
                return `<m:d><m:dPr><m:begChr m:val="${escapeXml(open)}"/><m:endChr m:val="${escapeXml(close)}"/></m:dPr><m:e>${convChildren()}</m:e></m:d>`;
            }

            case 'mspace':
                return '<m:r><m:rPr><m:nor/></m:rPr><m:t>&#160;</m:t></m:r>';

            case 'mtext': {
                const text = cleanMathText(node.textContent).replace(/ /g, '\u00A0');
                if (!text) return '';
                return `<m:r><m:rPr><m:nor/></m:rPr><m:t>${escapeXml(text)}</m:t></m:r>`;
            }

            case 'mi':
            case 'mn':
            case 'mo':
            case 'ms': {
                let text = cleanMathText(node.textContent);
                if (!text) return '';
                text = text.replace(/^ +| +$/g, m => '\u00A0'.repeat(m.length));
                const variant = node.getAttribute('mathvariant');
                const isNormal = variant === 'normal' || tag === 'ms' || (tag === 'mi' && text.length > 1);
                if (isNormal) {
                    return `<m:r><m:rPr><m:nor/></m:rPr><m:t>${escapeXml(text)}</m:t></m:r>`;
                }
                return `<m:r><m:t>${escapeXml(text)}</m:t></m:r>`;
            }

            default:
                return convChildren();
        }
    }

    function mathmlToOmml(mmlString) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(mmlString, 'application/xml');
        const mathEl = doc.documentElement;
        if (!mathEl || mathEl.localName === 'parsererror') {
            return '';
        }
        return convertMathMLNode(mathEl);
    }

    function waitForMathJax() {
        if (mathJaxReady) {
            return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
            const deadline = Date.now() + 20000;
            function check() {
                if (window.MathJax && MathJax.startup && MathJax.startup.promise) {
                    MathJax.startup.promise.then(() => {
                        if (typeof MathJax.tex2mml === 'function') {
                            mathJaxReady = true;
                            resolve();
                        } else {
                            reject(new Error('MathJax.tex2mml is unavailable'));
                        }
                    }).catch(reject);
                    return;
                }
                if (Date.now() > deadline) {
                    reject(new Error('Timed out waiting for MathJax startup'));
                    return;
                }
                setTimeout(check, 30);
            }
            check();
        });
    }

    function renderWordFormula(latex, formulaId) {
        const el = document.getElementById(formulaId);
        if (!el) return Promise.resolve();

        el.classList.add('word-formula');
        const isInline = Boolean(el.closest('td, th'));
        el.dataset.latex = latex;
        el.dataset.inline = isInline ? '1' : '0';
        delete el.dataset.mathml;
        delete el.dataset.omml;

        // Если MathJax полностью инициализирован, кэшируем OMML сразу синхронно
        if (mathJaxReady && window.MathJax && typeof MathJax.tex2mml === 'function') {
            try {
                const mml = MathJax.tex2mml(latex, { display: !isInline });
                el.dataset.mathml = mml;
                el.dataset.omml = mathmlToOmml(mml);
            } catch (err) {
                if (!err || err.message !== 'MathJax retry') {
                    console.error('MathJax tex2mml error:', err);
                }
            }
        }

        renderQueue = renderQueue
            .then(() => waitForMathJax())
            .then(async () => {
                if (el.dataset.latex !== latex) return;
                if (!el.dataset.omml) {
                    const mml = typeof MathJax.tex2mmlPromise === 'function'
                        ? await MathJax.tex2mmlPromise(latex, { display: !isInline })
                        : MathJax.tex2mml(latex, { display: !isInline });
                    el.dataset.mathml = mml;
                    el.dataset.omml = mathmlToOmml(mml);
                }
                if (typeof MathJax.typesetClear === 'function') {
                    MathJax.typesetClear([el]);
                }
                el.innerHTML = isInline ? `\\(${latex}\\)` : `\\[${latex}\\]`;
                return MathJax.typesetPromise([el]);
            })
            .catch(err => console.error('renderWordFormula error:', err));

        return renderQueue;
    }

    function resolveImageUrls(root) {
        root.querySelectorAll('img').forEach(img => {
            const raw = img.getAttribute('src');
            if (!raw) return;
            if (!/^(data:|https?:|file:)/i.test(raw)) {
                try {
                    img.setAttribute('src', new URL(raw, document.baseURI).href);
                } catch (err) {
                    console.error('Failed to resolve image URL:', raw, err);
                }
            }
        });
    }

    function getWordExportCss() {
        const css = typeof window.WORD_EXPORT_CSS === 'string'
            ? window.WORD_EXPORT_CSS.trim()
            : '';
        if (!css && !warnedMissingCss) {
            warnedMissingCss = true;
            console.warn('word-styles.js не подключён (window.WORD_EXPORT_CSS пуст)');
        }
        return css;
    }

    function stripCssComments(css) {
        return String(css).replace(/\/\*[\s\S]*?\*\//g, '');
    }

    function splitTopLevel(text, separator) {
        const parts = [];
        let current = '';
        let quote = null;
        let parenDepth = 0;

        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (quote) {
                current += ch;
                if (ch === '\\' && i + 1 < text.length) {
                    current += text[++i];
                } else if (ch === quote) {
                    quote = null;
                }
                continue;
            }
            if (ch === '\'' || ch === '"') {
                quote = ch;
                current += ch;
                continue;
            }
            if (ch === '(') {
                parenDepth++;
                current += ch;
                continue;
            }
            if (ch === ')' && parenDepth > 0) {
                parenDepth--;
                current += ch;
                continue;
            }
            if (ch === separator && parenDepth === 0) {
                parts.push(current);
                current = '';
                continue;
            }
            current += ch;
        }
        if (current) {
            parts.push(current);
        }
        return parts;
    }

    function parseDeclarations(declText) {
        if (!declText) return [];
        const result = [];
        const items = splitTopLevel(declText, ';');
        for (const rawItem of items) {
            const item = rawItem.trim();
            if (!item) continue;
            const colonIdx = item.indexOf(':');
            if (colonIdx === -1) continue;

            const prop = item.slice(0, colonIdx).trim().toLowerCase();
            let value = item.slice(colonIdx + 1).trim();
            if (!prop || !value) continue;

            let important = false;
            const impMatch = value.match(/^(.*?)\s*!\s*important$/i);
            if (impMatch) {
                important = true;
                value = impMatch[1].trim();
            }
            if (!value) continue;

            result.push({ prop, value, important });
        }
        return result;
    }

    function parseCssRules(cssText) {
        if (cssText === cachedCssText) {
            return cachedCssRules;
        }

        const cleaned = stripCssComments(cssText);
        const rules = [];
        let buffer = '';
        let quote = null;
        let i = 0;

        while (i < cleaned.length) {
            const ch = cleaned[i];

            if (quote) {
                buffer += ch;
                if (ch === '\\' && i + 1 < cleaned.length) {
                    buffer += cleaned[++i];
                } else if (ch === quote) {
                    quote = null;
                }
                i++;
                continue;
            }

            if (ch === '\'' || ch === '"') {
                quote = ch;
                buffer += ch;
                i++;
                continue;
            }

            if (ch === ';' && buffer.trim().startsWith('@')) {
                buffer = '';
                i++;
                continue;
            }

            if (ch === '{') {
                const selector = buffer.trim();
                buffer = '';
                i++;

                // Собираем содержимое блока с учётом вложенных { } и кавычек
                let depth = 1;
                let blockBody = '';
                let blockQuote = null;

                while (i < cleaned.length && depth > 0) {
                    const bch = cleaned[i];
                    if (blockQuote) {
                        blockBody += bch;
                        if (bch === '\\' && i + 1 < cleaned.length) {
                            blockBody += cleaned[++i];
                        } else if (bch === blockQuote) {
                            blockQuote = null;
                        }
                    } else if (bch === '\'' || bch === '"') {
                        blockQuote = bch;
                        blockBody += bch;
                    } else if (bch === '{') {
                        depth++;
                        blockBody += bch;
                    } else if (bch === '}') {
                        depth--;
                        if (depth > 0) {
                            blockBody += bch;
                        }
                    } else {
                        blockBody += bch;
                    }
                    i++;
                }

                // @-правила (@page, @media и т.д.) не инлайним — они остаются в <style> в <head>
                if (!selector || selector.startsWith('@')) {
                    continue;
                }

                const declarations = parseDeclarations(blockBody);
                if (declarations.length > 0) {
                    rules.push({ selector, declarations });
                }
                continue;
            }

            buffer += ch;
            i++;
        }

        cachedCssText = cssText;
        cachedCssRules = rules;
        return rules;
    }

    function mergeElementStyles(el, cssDeclarations) {
        const inlineDecls = parseDeclarations(el.getAttribute('style') || '');
        const merged = new Map();

        for (const decl of cssDeclarations) {
            const existing = merged.get(decl.prop);
            if (existing && existing.important && !decl.important) {
                continue;
            }
            merged.set(decl.prop, decl);
        }

        for (const decl of inlineDecls) {
            const existing = merged.get(decl.prop);
            if (existing && existing.important && !decl.important) {
                continue;
            }
            merged.set(decl.prop, decl);
        }

        if (merged.size === 0) return;

        const styleStr = Array.from(merged.values())
            .map(d => `${d.prop}: ${d.value}${d.important ? ' !important' : ''};`)
            .join(' ');
        el.setAttribute('style', styleStr);
    }

    function prepareWordStructure(root) {
        // Добавляем MsoNormal, сохраняя исходные классы до применения CSS-селекторов
        root.querySelectorAll('.mso-normal, .mso-heading').forEach(el => {
            el.classList.add('MsoNormal');
        });

        root.querySelectorAll('table').forEach(table => {
            table.setAttribute('border', '1');
            table.setAttribute('cellspacing', '0');
            table.setAttribute('cellpadding', '5');

            const parent = table.parentElement;
            if (parent && parent.classList.contains('table-container')) {
                parent.setAttribute('align', 'center');
            } else if (!parent || parent.getAttribute('align') !== 'center') {
                const wrapper = document.createElement('div');
                wrapper.setAttribute('align', 'center');
                table.replaceWith(wrapper);
                wrapper.appendChild(table);
            }
        });
    }

    function applyWordStylesFromCss(root, cssText) {
        if (!cssText) return;
        const rules = parseCssRules(cssText);
        const elementDecls = new Map();

        for (const rule of rules) {
            let matched;
            try {
                matched = root.querySelectorAll(rule.selector);
            } catch (err) {
                console.warn('Некорректный CSS-селектор в word-styles.js:', rule.selector, err);
                continue;
            }

            matched.forEach(el => {
                let list = elementDecls.get(el);
                if (!list) {
                    list = [];
                    elementDecls.set(el, list);
                }
                for (const decl of rule.declarations) {
                    list.push(decl);
                }
            });
        }

        elementDecls.forEach((decls, el) => {
            mergeElementStyles(el, decls);
        });
    }

    function finalizeWordClasses(root) {
        root.querySelectorAll('.mso-normal, .mso-heading, .word-formula-block, .formula-center, .formula-left, .formula-indent, .formula-right').forEach(el => {
            el.classList.remove('mso-normal', 'mso-heading', 'word-formula-block', 'formula-center', 'formula-left', 'formula-indent', 'formula-right');
        });
    }

    function buildWordDocumentHtml(bodyInnerHtml, cssText) {
        const styleBlock = cssText ? `<style>\n${cssText}\n</style>` : '';
        return `<html xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:w="urn:schemas-microsoft-com:office:word"
xmlns:m="${OMML_NS}"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
${styleBlock}
</head>
<body>
${bodyInnerHtml}
</body>
</html>`;
    }

    function replaceWordFormulasWithOmml(root) {
        root.querySelectorAll('.word-formula').forEach(el => {
            let omml = el.dataset.omml;
            const isInline = el.dataset.inline === '1' || Boolean(el.closest('td, th'));
            if (!omml && el.dataset.latex && window.MathJax && typeof MathJax.tex2mml === 'function') {
                try {
                    omml = mathmlToOmml(MathJax.tex2mml(el.dataset.latex, { display: !isInline }));
                } catch (err) {
                    console.error('Fallback OMML error:', err);
                }
            }
            if (!omml) {
                // Невычисленная формула (*формула*) остаётся как есть
                return;
            }

            const conditionalOmml = `<!--[if gte msEquation 12]>${omml}<![endif]-->`;
            const wrapper = document.createElement('div');
            if (isInline || el.tagName === 'SPAN') {
                wrapper.innerHTML = `<span>${conditionalOmml}</span>`;
                el.replaceWith(wrapper.firstChild);
            } else {
                const p = document.createElement('p');
                p.className = 'MsoNormal word-formula-block';
                if (el.id) {
                    p.id = el.id;
                }
                el.classList.forEach(cls => {
                    if (cls !== 'word-formula') {
                        p.classList.add(cls);
                    }
                });
                p.dataset.blockOmml = omml;
                el.replaceWith(p);
            }
        });
    }

    function injectBlockOmml(root) {
        root.querySelectorAll('p[data-block-omml]').forEach(p => {
            const omml = p.dataset.blockOmml;
            delete p.dataset.blockOmml;
            if (!omml) return;

            const align = (p.style.textAlign || '').trim().toLowerCase();
            let jc = 'left';
            if (align === 'center' || align === 'left' || align === 'right') {
                jc = align;
            } else if (p.classList.contains('formula-center')) {
                jc = 'center';
            } else if (p.classList.contains('formula-right')) {
                jc = 'right';
            }

            const ommlPara =
                `<m:oMathPara xmlns:m="${OMML_NS}">` +
                    `<m:oMathParaPr><m:jc m:val="${jc}"/></m:oMathParaPr>` +
                    omml +
                `</m:oMathPara>`;

            p.innerHTML = `<!--[if gte msEquation 12]>${ommlPara}<![endif]-->`;
        });
    }

    function transformFragmentForWord(fragmentRoot) {
        const clone = fragmentRoot.cloneNode(true);

        clone.querySelectorAll('.no-copy, script, style, canvas, [id^="hiddenFormula"]').forEach(el => el.remove());

        const hasMeaningfulContent =
            clone.textContent.trim() !== '' ||
            Boolean(clone.querySelector('img, table, .word-formula'));

        if (!hasMeaningfulContent) {
            return null;
        }

        const plainClone = clone.cloneNode(true);
        plainClone.querySelectorAll('.word-formula').forEach(el => {
            const latex = el.dataset.latex || el.textContent.trim();
            el.replaceWith(document.createTextNode(latex));
        });
        const plainText = (plainClone.innerText || plainClone.textContent || '')
            .replace(/\n{3,}/g, '\n\n')
            .trim();

        resolveImageUrls(clone);
        replaceWordFormulasWithOmml(clone);
        prepareWordStructure(clone);

        const cssText = getWordExportCss();
        applyWordStylesFromCss(clone, cssText);
        injectBlockOmml(clone);
        finalizeWordClasses(clone);

        return {
            html: buildWordDocumentHtml(clone.innerHTML, cssText),
            plainText
        };
    }

    function handleCopyEvent(event) {
        const active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
            return;
        }

        const selection = window.getSelection();
        if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
            return;
        }

        const range = selection.getRangeAt(0);
        const container = document.createElement('div');

        const commonEl = range.commonAncestorContainer.nodeType === 1
            ? range.commonAncestorContainer
            : range.commonAncestorContainer.parentElement;
        const singleFormula = commonEl ? commonEl.closest('.word-formula') : null;

        if (singleFormula) {
            container.appendChild(singleFormula.cloneNode(true));
        } else {
            container.appendChild(range.cloneContents());
        }

        const hasRelevantNodes = Boolean(
            container.querySelector('.word-formula, img, table, .mso-normal, .mso-heading, .chapter-heading, .subchapter-heading, .subchapter-heading-0, ul, li')
        ) || Boolean(
            commonEl && commonEl.closest('.mso-normal, .mso-heading, .content-container, .subcontent-container, .table-container, ul, table')
        );

        if (!hasRelevantNodes) {
            return;
        }

        const result = transformFragmentForWord(container);
        if (!result) {
            return;
        }

        event.clipboardData.setData('text/html', result.html);
        event.clipboardData.setData('text/plain', result.plainText);
        event.preventDefault();
    }

    document.addEventListener('copy', handleCopyEvent);

    window.renderWordFormula = renderWordFormula;
    window.WordCopy = {
        renderWordFormula,
        mathmlToOmml,
        transformFragmentForWord,
        getWordExportCss,
        whenIdle: () => renderQueue
    };
})();

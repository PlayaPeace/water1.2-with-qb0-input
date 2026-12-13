'use strict';

(function () {
    const OMML_NS = 'http://schemas.microsoft.com/office/2004/12/omml';
    let renderQueue = Promise.resolve();
    let mathJaxReady = false;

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

    function applyWordInlineStyles(root) {
        root.querySelectorAll('.mso-normal').forEach(el => {
            el.setAttribute('class', 'MsoNormal');
            el.setAttribute(
                'style',
                "font-family:'Times New Roman',serif;font-size:14pt;line-height:150%;text-indent:1.25cm;margin:0 0 6pt 0;color:#000000;"
            );
        });

        root.querySelectorAll('.mso-heading').forEach(el => {
            el.setAttribute('class', 'MsoNormal');
            el.setAttribute(
                'style',
                "font-family:'Times New Roman',serif;font-size:14pt;line-height:150%;text-align:center;margin:12pt 0 6pt 0;color:#000000;"
            );
        });

        root.querySelectorAll('.chapter-heading').forEach(el => {
            el.setAttribute(
                'style',
                "font-family:'Times New Roman',serif;font-size:14pt;font-weight:bold;text-align:center;margin:12pt 0;color:#000000;"
            );
        });

        root.querySelectorAll('.subchapter-heading, .subchapter-heading-0').forEach(el => {
            el.setAttribute(
                'style',
                "font-family:'Times New Roman',serif;font-size:14pt;font-weight:bold;text-align:left;text-indent:1.25cm;margin:10pt 0 6pt 0;color:#000000;"
            );
        });

        root.querySelectorAll('table').forEach(table => {
            table.setAttribute('border', '1');
            table.setAttribute('cellspacing', '0');
            table.setAttribute('cellpadding', '5');
            table.setAttribute(
                'style',
                "border-collapse:collapse;font-family:'Times New Roman',serif;font-size:14pt;margin:6pt auto;"
            );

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

        root.querySelectorAll('td, th').forEach(cell => {
            cell.setAttribute(
                'style',
                "border:1pt solid #000000;padding:4pt 8pt;text-align:center;font-family:'Times New Roman',serif;font-size:14pt;"
            );
        });

        root.querySelectorAll('ul').forEach(ul => {
            ul.setAttribute(
                'style',
                "list-style-type:disc;margin:6pt 0 6pt 36pt;font-family:'Times New Roman',serif;font-size:14pt;line-height:150%;color:#000000;"
            );
        });

        root.querySelectorAll('li').forEach(li => {
            li.setAttribute(
                'style',
                "margin-bottom:4pt;font-family:'Times New Roman',serif;font-size:14pt;line-height:150%;color:#000000;"
            );
        });
    }

    function buildWordDocumentHtml(bodyInnerHtml) {
        return `<html xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:w="urn:schemas-microsoft-com:office:word"
xmlns:m="${OMML_NS}"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<style>
p.MsoNormal, div.MsoNormal {
    font-family: 'Times New Roman', serif;
    font-size: 14pt;
    line-height: 150%;
    color: #000000;
}
</style>
</head>
<body>
${bodyInnerHtml}
</body>
</html>`;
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
        applyWordInlineStyles(clone);

        clone.querySelectorAll('.word-formula').forEach(el => {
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
            } else {
                wrapper.innerHTML = `<p class="MsoNormal" style="font-family:'Times New Roman',serif;font-size:14pt;line-height:150%;text-indent:1.25cm;margin:6pt 0;color:#000000;">${conditionalOmml}</p>`;
            }
            el.replaceWith(wrapper.firstChild);
        });

        return {
            html: buildWordDocumentHtml(clone.innerHTML),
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
        whenIdle: () => renderQueue
    };
})();

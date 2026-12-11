import { jsPDF } from 'jspdf';
import {
  OmrLanguage,
  OptionIndex,
  getOptionLetters,
  toLocalizedNumber,
} from './omr';
import { BoardQuestion, QuestionPaperMeta } from './questionPaper';
import {
  paginateQuestionsToBoardPages,
  shouldUseTwoColumnOptions,
} from './questionPaperLayout';

interface ExportQuestionPaperParams {
  lang: OmrLanguage;
  meta: QuestionPaperMeta;
  questions: BoardQuestion[];
  subjectCode: (number | null)[];
  setCode: OptionIndex | null;
  correctAnswers?: Record<number, OptionIndex>;
  showAnswerMarks?: boolean;
  filenamePrefix?: string;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let currentLine = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${currentLine} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else {
        lines.push(currentLine);
        currentLine = words[i];
      }
    }
    lines.push(currentLine);
  }

  return lines;
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function renderQuestionPaperCanvases({
  lang,
  meta,
  questions,
  subjectCode,
  setCode,
  correctAnswers = {},
  showAnswerMarks = false,
}: Omit<ExportQuestionPaperParams, 'filenamePrefix'>): Promise<HTMLCanvasElement[]> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const loadedImages = new Map<string, HTMLImageElement>();
  const urlSet = new Set<string>();
  questions.forEach((q) => {
    if (q.stimulusImage) urlSet.add(q.stimulusImage);
    q.optionImages?.forEach((imgUrl) => {
      if (imgUrl) urlSet.add(imgUrl);
    });
  });
  const uniqueImgUrls = Array.from(urlSet);
  if (uniqueImgUrls.length > 0) {
    await Promise.all(
      uniqueImgUrls.map(async (url) => {
        const el = await loadImageElement(url);
        if (el) loadedImages.set(url, el);
      })
    );
  }

  const isBn = lang === 'bn';
  const letters = getOptionLetters(lang);
  const FONT_MAIN = isBn
    ? '"Noto Serif Bengali", "SolaimanLipi", "Kalpurush", "Noto Sans Bengali", serif'
    : '"Tinos", "Times New Roman", Times, Georgia, serif';
  const FONT_HEADING = isBn
    ? '"Noto Serif Bengali", "SolaimanLipi", "Kalpurush", "Noto Sans Bengali", serif'
    : '"Plus Jakarta Sans", Arial, sans-serif';
  const FONT_SERIF = '"Tinos", "Times New Roman", Times, Georgia, serif';

  const canvases: HTMLCanvasElement[] = [];
  const W = 720;
  const H = 1018;
  const SCALE = 3;
  const PAD_X = 42;
  const PAD_TOP = 30;
  const CONTENT_W = W - PAD_X * 2; // 636
  const COL_GAP = 24;
  const COL_W = (CONTENT_W - COL_GAP) / 2; // 306
  const ROMAN_LABELS = ['i.', 'ii.', 'iii.', 'iv.'];

  const pages = paginateQuestionsToBoardPages(questions, lang);

  const renderQuestionColumn = (
    ctx: CanvasRenderingContext2D,
    colQuestions: BoardQuestion[],
    colX: number,
    startY: number,
    maxBottomY: number
  ) => {
    if (colQuestions.length === 0) return;

    const measureQuestionHeight = (q: BoardQuestion): number => {
      let h = 0;
      if (q.stimulusPrompt) {
        ctx.font = `600 11.5px ${FONT_MAIN}`;
        h += wrapLines(ctx, q.stimulusPrompt, COL_W).length * 16 + 2;
      }
      if (q.stimulusImage) {
        h += (q.stimulusImageHeight ?? 105) + 8;
      }
      if (q.stimulusBody) {
        ctx.font = `400 11.3px ${FONT_MAIN}`;
        h += wrapLines(ctx, q.stimulusBody, COL_W).length * 16 + 4;
      }
      const bodyW = COL_W - 24;
      ctx.font = `400 11.5px ${FONT_MAIN}`;
      h += wrapLines(ctx, q.question, bodyW).length * 16.3;

      if (q.statements && q.statements.length > 0) {
        h += 2;
        const stmtTextW = bodyW - 10 - 22;
        ctx.font = `400 11.3px ${FONT_MAIN}`;
        q.statements.forEach((st) => {
          h += wrapLines(ctx, st, stmtTextW).length * 15.5;
        });
      }
      if (q.subQuestion) {
        h += 2;
        ctx.font = `400 11.5px ${FONT_MAIN}`;
        h += wrapLines(ctx, q.subQuestion, bodyW).length * 16;
      }
      h += 2;
      const useTwoCol = shouldUseTwoColumnOptions(q.options, lang, q.optionImages);
      const optImgTargetH = q.optionImageHeight ?? 44;
      if (useTwoCol) {
        const halfW = (bodyW - 8) / 2;
        for (let row = 0; row < 2; row++) {
          let maxRowH = 16;
          for (let col = 0; col < 2; col++) {
            const optIdx = row * 2 + col;
            ctx.font = `500 11.5px ${FONT_MAIN}`;
            const prefixW = ctx.measureText(`(${letters[optIdx]})`).width;
            ctx.font = `400 11.5px ${FONT_MAIN}`;
            const optText = q.options[optIdx].trim();
            const textH = optText
              ? wrapLines(ctx, q.options[optIdx], halfW - prefixW - 4).length * 15.8
              : 0;
            const imgH = q.optionImages?.[optIdx] ? optImgTargetH + 3 : 0;
            maxRowH = Math.max(maxRowH, textH + imgH);
          }
          h += maxRowH + 2;
        }
      } else {
        for (let optIdx = 0; optIdx < 4; optIdx++) {
          ctx.font = `500 11.5px ${FONT_MAIN}`;
          const prefixW = ctx.measureText(`(${letters[optIdx]})`).width;
          ctx.font = `400 11.5px ${FONT_MAIN}`;
          const optText = q.options[optIdx].trim();
          const textH = optText
            ? wrapLines(ctx, q.options[optIdx], bodyW - prefixW - 5).length * 15.8
            : 0;
          const imgH = q.optionImages?.[optIdx] ? optImgTargetH + 4 : 0;
          h += Math.max(16, textH + imgH);
        }
      }
      return h;
    };

    const qHeights = colQuestions.map(measureQuestionHeight);
    const totalContentH = qHeights.reduce((sum, h) => sum + h, 0);
    const availableH = maxBottomY - startY;
    const baseGap = colQuestions.length >= 5 ? 8.5 : 14;
    const spareH = availableH - totalContentH;

    const gapBetween =
      colQuestions.length >= 5
        ? Math.max(6, spareH / Math.max(1, colQuestions.length - 1))
        : baseGap;

    let y = startY;

    for (const q of colQuestions) {
      ctx.fillStyle = '#111111';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      // Stimulus Prompt
      if (q.stimulusPrompt) {
        ctx.font = `600 11.5px ${FONT_MAIN}`;
        const lines = wrapLines(ctx, q.stimulusPrompt, COL_W);
        for (const line of lines) {
          ctx.fillText(line, colX, y);
          y += 16;
        }
        y += 2;
      }

      // Stimulus Image / Diagram
      if (q.stimulusImage) {
        const targetH = q.stimulusImageHeight ?? 105;
        const imgEl = loadedImages.get(q.stimulusImage);
        if (imgEl && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
          const aspect = imgEl.naturalWidth / imgEl.naturalHeight;
          let drawH = targetH;
          let drawW = drawH * aspect;
          if (drawW > COL_W) {
            drawW = COL_W;
            drawH = drawW / aspect;
          }
          const drawX = colX + (COL_W - drawW) / 2;
          const drawY = y + 3 + (targetH - drawH) / 2;
          ctx.drawImage(imgEl, drawX, drawY, drawW, drawH);
        }
        y += targetH + 8;
      }

      // Stimulus Body
      if (q.stimulusBody) {
        ctx.font = `400 11.3px ${FONT_MAIN}`;
        const lines = wrapLines(ctx, q.stimulusBody, COL_W);
        for (const line of lines) {
          ctx.fillText(line, colX, y);
          y += 16;
        }
        y += 4;
      }

      // Question Number + Stem
      const numLabel = isBn
        ? `${toLocalizedNumber(q.number, 'bn')}।`
        : `${q.number}.`;
      const numColW = 24;
      const bodyX = colX + numColW;
      const bodyW = COL_W - numColW;

      ctx.font = `500 11.5px ${FONT_MAIN}`;
      ctx.fillText(numLabel, colX, y);

      ctx.font = `400 11.5px ${FONT_MAIN}`;
      const stemLines = wrapLines(ctx, q.question, bodyW);
      for (const line of stemLines) {
        ctx.fillText(line, bodyX, y);
        y += 16.3;
      }

      // Roman numeral statements
      if (q.statements && q.statements.length > 0) {
        y += 2;
        const stmtIndent = bodyX + 10;
        const romanW = 22;
        const stmtTextX = stmtIndent + romanW;
        const stmtTextW = bodyW - 10 - romanW;

        q.statements.forEach((st, idx) => {
          ctx.font = `italic 11.5px ${FONT_SERIF}`;
          ctx.fillText(ROMAN_LABELS[idx] ?? `${idx + 1}.`, stmtIndent, y);

          ctx.font = `400 11.3px ${FONT_MAIN}`;
          const stLines = wrapLines(ctx, st, stmtTextW);
          for (const line of stLines) {
            ctx.fillText(line, stmtTextX, y);
            y += 15.5;
          }
        });
      }

      // Sub-question
      if (q.subQuestion) {
        y += 2;
        ctx.font = `400 11.5px ${FONT_MAIN}`;
        const subLines = wrapLines(ctx, q.subQuestion, bodyW);
        for (const line of subLines) {
          ctx.fillText(line, bodyX, y);
          y += 16;
        }
      }

      // Options
      y += 2;
      const correctIdx = showAnswerMarks ? correctAnswers[q.number] : undefined;
      const useTwoCol = shouldUseTwoColumnOptions(q.options, lang, q.optionImages);
      const optImgTargetH = q.optionImageHeight ?? 44;

      if (useTwoCol) {
        const halfW = (bodyW - 8) / 2;
        for (let row = 0; row < 2; row++) {
          let maxRowH = 16;
          for (let col = 0; col < 2; col++) {
            const optIdx = row * 2 + col;
            const ox = bodyX + col * (halfW + 8);
            const prefix = `(${letters[optIdx]})`;

            ctx.font = `500 11.5px ${FONT_MAIN}`;
            const prefixW = ctx.measureText(prefix).width;

            if (correctIdx === optIdx) {
              ctx.save();
              ctx.fillStyle = 'rgba(220, 38, 38, 0.8)';
              ctx.beginPath();
              ctx.arc(ox + prefixW / 2, y + 6.5, 6.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }

            ctx.fillStyle = '#111111';
            ctx.fillText(prefix, ox, y);

            const availW = halfW - prefixW - 4;
            let optY = y;
            if (q.options[optIdx].trim()) {
              ctx.font = `400 11.5px ${FONT_MAIN}`;
              const optLines = wrapLines(ctx, q.options[optIdx], availW);
              optLines.forEach((ol, li) => {
                ctx.fillText(ol, ox + prefixW + 4, optY + li * 15.8);
              });
              optY += optLines.length * 15.8;
            }

            const optImgUrl = q.optionImages?.[optIdx];
            if (optImgUrl) {
              const imgEl = loadedImages.get(optImgUrl);
              if (imgEl && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
                const aspect = imgEl.naturalWidth / imgEl.naturalHeight;
                let drawH = optImgTargetH;
                let drawW = drawH * aspect;
                if (drawW > availW) {
                  drawW = availW;
                  drawH = drawW / aspect;
                }
                const drawY = optY + 1 + (optImgTargetH - drawH) / 2;
                ctx.drawImage(imgEl, ox + prefixW + 4, drawY, drawW, drawH);
              }
              optY += optImgTargetH + 3;
            }

            maxRowH = Math.max(maxRowH, optY - y);
          }
          y += maxRowH + 2;
        }
      } else {
        for (let optIdx = 0; optIdx < 4; optIdx++) {
          const prefix = `(${letters[optIdx]})`;
          ctx.font = `500 11.5px ${FONT_MAIN}`;
          const prefixW = ctx.measureText(prefix).width;

          if (correctIdx === optIdx) {
            ctx.save();
            ctx.fillStyle = 'rgba(220, 38, 38, 0.8)';
            ctx.beginPath();
            ctx.arc(bodyX + prefixW / 2, y + 6.5, 6.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          ctx.fillStyle = '#111111';
          ctx.fillText(prefix, bodyX, y);

          const availW = bodyW - prefixW - 5;
          let optY = y;
          if (q.options[optIdx].trim()) {
            ctx.font = `400 11.5px ${FONT_MAIN}`;
            const optLines = wrapLines(ctx, q.options[optIdx], availW);
            for (const ol of optLines) {
              ctx.fillText(ol, bodyX + prefixW + 5, optY);
              optY += 15.8;
            }
          }

          const optImgUrl = q.optionImages?.[optIdx];
          if (optImgUrl) {
            const imgEl = loadedImages.get(optImgUrl);
            if (imgEl && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
              const aspect = imgEl.naturalWidth / imgEl.naturalHeight;
              let drawH = optImgTargetH;
              let drawW = drawH * aspect;
              if (drawW > availW) {
                drawW = availW;
                drawH = drawW / aspect;
              }
              const drawY = optY + 1 + (optImgTargetH - drawH) / 2;
              ctx.drawImage(imgEl, bodyX + prefixW + 5, drawY, drawW, drawH);
            }
            optY += optImgTargetH + 4;
          }

          y = Math.max(y + 16, optY);
        }
      }

      y += gapBetween;
    }
  };

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const page = pages[pIdx];
    const isFirstPage = pIdx === 0;
    const hasNextPage = pIdx < pages.length - 1;

    const canvas = document.createElement('canvas');
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#111111';
    ctx.textBaseline = 'top';

    let bodyStartY = PAD_TOP;

    if (isFirstPage) {
      // Top row
      ctx.font = `400 11.5px ${FONT_HEADING}`;
      ctx.textAlign = 'left';
      ctx.fillText(meta.topLeftTag, PAD_X, PAD_TOP);

      ctx.font = `500 11.5px ${FONT_HEADING}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        isBn ? toLocalizedNumber(meta.centerCode, 'bn') : meta.centerCode,
        W / 2,
        PAD_TOP
      );

      ctx.font = `600 13px ${FONT_HEADING}`;
      ctx.textAlign = 'right';
      ctx.fillText(
        isBn ? toLocalizedNumber(meta.yearCode, 'bn') : meta.yearCode,
        W - PAD_X,
        PAD_TOP
      );

      const headerTop = PAD_TOP + 20;

      // Optional Board Title left
      if (meta.boardTitle.trim()) {
        ctx.save();
        ctx.fillStyle = '#b91c1c';
        ctx.font = `800 20px ${FONT_HEADING}`;
        ctx.textAlign = 'left';
        ctx.fillText(meta.boardTitle, PAD_X, headerTop + 28);
        ctx.restore();
      }

      // Center Exam Stack
      const centerStack: { text: string; font: string }[] = [
        { text: meta.examLabel, font: `700 13.5px ${FONT_HEADING}` },
        { text: meta.subjectName, font: `700 13.5px ${FONT_HEADING}` },
      ];
      if (meta.syllabusLine.trim()) {
        centerStack.push({
          text: meta.syllabusLine,
          font: `400 12.5px ${FONT_HEADING}`,
        });
      }
      if (meta.paperLine.trim()) {
        centerStack.push({
          text: meta.paperLine,
          font: `400 12.5px ${FONT_HEADING}`,
        });
      }
      centerStack.push({
        text: isBn ? `সময়—${meta.durationText}` : `Time—${meta.durationText}`,
        font: `400 12.5px ${FONT_HEADING}`,
      });
      centerStack.push({
        text: isBn
          ? `পূর্ণমান—${toLocalizedNumber(meta.fullMarksText, 'bn')}`
          : `Full marks—${meta.fullMarksText}`,
        font: `400 12.5px ${FONT_HEADING}`,
      });

      let cy = headerTop;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#111111';
      centerStack.forEach((item) => {
        ctx.font = item.font;
        ctx.fillText(item.text, W / 2 - 20, cy);
        cy += 17.8;
      });

      // Right Subject Code & Set Box
      const boxW = 210;
      const boxH = 84;
      const boxX = W - PAD_X - boxW;
      const boxY = headerTop + 2;

      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(boxX, boxY, boxW, boxH);

      // Subject Code Row
      ctx.textAlign = 'left';
      ctx.font = `500 11.5px ${FONT_HEADING}`;
      ctx.fillText(isBn ? 'বিষয় কোড :' : 'Subject Code :', boxX + 13, boxY + 17);

      const codeBoxesX = boxX + boxW - 13 - 75;
      const codeBoxesY = boxY + 11;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(codeBoxesX, codeBoxesY, 75, 24);
      for (let i = 1; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(codeBoxesX + i * 25, codeBoxesY);
        ctx.lineTo(codeBoxesX + i * 25, codeBoxesY + 24);
        ctx.stroke();
      }
      ctx.font = `600 13px ${FONT_HEADING}`;
      ctx.textAlign = 'center';
      for (let i = 0; i < 3; i++) {
        const d = subjectCode[i];
        if (d !== null && d !== undefined) {
          ctx.fillText(
            isBn ? toLocalizedNumber(d, 'bn') : String(d),
            codeBoxesX + i * 25 + 12.5,
            codeBoxesY + 5
          );
        }
      }

      // Set Code Row
      ctx.textAlign = 'left';
      ctx.font = `500 11.5px ${FONT_HEADING}`;
      ctx.fillText(isBn ? 'সেট :' : 'Set :', boxX + 36, boxY + 51);

      const setBoxX = boxX + boxW - 37 - 27;
      const setBoxY = boxY + 46;
      ctx.strokeRect(setBoxX, setBoxY, 27, 25);
      if (setCode !== null) {
        ctx.font = `700 13.5px ${FONT_HEADING}`;
        ctx.textAlign = 'center';
        ctx.fillText(letters[setCode], setBoxX + 13.5, setBoxY + 5);
      }

      // Notice rules
      const rule1Y = Math.max(cy + 6, boxY + boxH + 14);
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(PAD_X, rule1Y);
      ctx.lineTo(W - PAD_X, rule1Y);
      ctx.stroke();

      const notePrefix = isBn ? 'বিশেষ দ্রষ্টব্য : ' : 'Special Note : ';
      ctx.font = `400 11px ${FONT_HEADING}`;
      const noteLines = wrapLines(ctx, `${notePrefix}${meta.specialNote}`, CONTENT_W);
      let ny = rule1Y + 5;
      ctx.textAlign = 'left';
      for (const nl of noteLines) {
        ctx.fillText(nl, PAD_X, ny);
        ny += 14.5;
      }

      const rule2Y = ny + 3;
      ctx.beginPath();
      ctx.moveTo(PAD_X, rule2Y);
      ctx.lineTo(W - PAD_X, rule2Y);
      ctx.stroke();

      ctx.font = `700 11.5px ${FONT_HEADING}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        isBn
          ? 'প্রশ্নপত্রে কোনো প্রকার দাগ/চিহ্ন দেয়া যাবে না।'
          : 'Do not put any mark or sign on the question paper.',
        W / 2,
        rule2Y + 7
      );

      bodyStartY = rule2Y + 28;
    } else {
      // Subsequent page header
      ctx.font = `500 11.5px ${FONT_HEADING}`;
      ctx.textAlign = 'left';
      ctx.fillText(meta.subjectName, PAD_X, PAD_TOP);

      ctx.font = `700 11.5px ${FONT_HEADING}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        isBn
          ? `পৃষ্ঠা — ${toLocalizedNumber(pIdx + 1, 'bn')}`
          : `Page — ${pIdx + 1}`,
        W / 2,
        PAD_TOP
      );

      if (setCode !== null) {
        ctx.font = `400 11.5px ${FONT_HEADING}`;
        ctx.textAlign = 'right';
        ctx.fillText(
          `${isBn ? 'সেট' : 'Set'}: ${letters[setCode]}`,
          W - PAD_X,
          PAD_TOP
        );
      }

      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD_X, PAD_TOP + 18);
      ctx.lineTo(W - PAD_X, PAD_TOP + 18);
      ctx.stroke();

      bodyStartY = PAD_TOP + 30;
    }

    // Two Columns filling full page height down to footer
    const maxColBottomY = H - 48;
    renderQuestionColumn(ctx, page.leftColumn, PAD_X, bodyStartY, maxColBottomY);
    renderQuestionColumn(
      ctx,
      page.rightColumn,
      PAD_X + COL_W + COL_GAP,
      bodyStartY,
      maxColBottomY
    );

    // Footer
    if (questions.length > 0) {
      ctx.fillStyle = hasNextPage ? '#111111' : '#475569';
      ctx.font = `${!isBn ? 'italic ' : ''}500 11.5px ${FONT_MAIN}`;
      ctx.textAlign = 'right';
      ctx.fillText(
        hasNextPage
          ? isBn
            ? '[পর পৃষ্ঠা দ্রষ্টব্য'
            : '[Please turn over'
          : isBn
          ? '[সমাপ্ত]'
          : '[End]',
        W - PAD_X,
        H - 36
      );
    }

    canvases.push(canvas);
  }

  return canvases;
}

export async function downloadQuestionPaperPngs({
  filenamePrefix = 'SSC_Question_Paper',
  ...params
}: ExportQuestionPaperParams): Promise<void> {
  const canvases = await renderQuestionPaperCanvases(params);
  for (let i = 0; i < canvases.length; i++) {
    const dataUrl = canvases[i].toDataURL('image/png', 1.0);
    const link = document.createElement('a');
    const pageSuffix = canvases.length > 1 ? `_Page_${i + 1}` : '';
    link.download = `${filenamePrefix}${pageSuffix}.png`;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

export async function downloadQuestionPaperPdf({
  filenamePrefix = 'SSC_Question_Paper',
  ...params
}: ExportQuestionPaperParams): Promise<void> {
  const canvases = await renderQuestionPaperCanvases(params);
  if (canvases.length === 0) return;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  canvases.forEach((canvas, idx) => {
    if (idx > 0) {
      doc.addPage('a4', 'portrait');
    }
    const dataUrl = canvas.toDataURL('image/png', 1.0);
    doc.addImage(dataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  });

  doc.save(`${filenamePrefix}.pdf`);
}

export async function downloadAllFourSetsPdf({
  lang,
  meta,
  sets,
  subjectCode,
  showAnswerMarks = false,
  filenamePrefix = 'SSC_Question_Paper_4_Sets',
}: {
  lang: OmrLanguage;
  meta: QuestionPaperMeta;
  sets: Record<
    OptionIndex,
    {
      questions: BoardQuestion[];
      answers: Record<number, OptionIndex>;
    }
  >;
  subjectCode: (number | null)[];
  showAnswerMarks?: boolean;
  filenamePrefix?: string;
}): Promise<void> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  let addedAnyPage = false;

  for (const setCode of [0, 1, 2, 3] as OptionIndex[]) {
    const setItem = sets[setCode];
    if (!setItem || setItem.questions.length === 0) continue;

    const canvases = await renderQuestionPaperCanvases({
      lang,
      meta,
      questions: setItem.questions,
      subjectCode,
      setCode,
      correctAnswers: setItem.answers,
      showAnswerMarks,
    });

    for (const canvas of canvases) {
      if (addedAnyPage) {
        doc.addPage('a4', 'portrait');
      }
      const dataUrl = canvas.toDataURL('image/png', 1.0);
      doc.addImage(dataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
      addedAnyPage = true;
    }
  }

  if (addedAnyPage) {
    doc.save(`${filenamePrefix}.pdf`);
  }
}

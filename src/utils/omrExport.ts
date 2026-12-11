import { jsPDF } from 'jspdf';
import {
  AppMode,
  EvaluationResult,
  OmrLanguage,
  OmrMetadataState,
  OptionIndex,
  getOptionLetters,
  toLocalizedNumber,
} from './omr';

const PINK_BORDER = '#D26B9F';
const PINK_STRIPE = '#FCE4F0';
const MAGENTA_PRIMARY = '#D11479';

interface ExportOmrParams {
  lang: OmrLanguage;
  mode: AppMode;
  answers: Record<number, OptionIndex>;
  correctAnswers?: Record<number, OptionIndex>;
  metadata: OmrMetadataState;
  evaluation?: EvaluationResult | null;
  filename?: string;
}

async function renderOmrSheetCanvas({
  lang,
  mode,
  answers,
  correctAnswers = {},
  metadata,
  evaluation,
}: Omit<ExportOmrParams, 'filename'>): Promise<HTMLCanvasElement | null> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const isBn = lang === 'bn';
  const letters = getOptionLetters(lang);
  const FONT_MAIN = isBn
    ? '"Noto Serif Bengali", "SolaimanLipi", "Kalpurush", "Noto Sans Bengali", serif'
    : '"Plus Jakarta Sans", Arial, sans-serif';

  // Exact A4 proportion (210mm x 297mm -> 720 x 1018 logical, exported at 3x = 2160 x 3054 print-ready A4 PNG)
  const W = 720;
  const H = 1018;
  const SCALE = 3;

  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(SCALE, SCALE);

  // Crisp white A4 page background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  const padX = 28;
  const padTop = 20;

  // 4 Corner alignment squares
  const drawSquare = (x: number, y: number, size: number) => {
    ctx.fillStyle = '#262626';
    ctx.fillRect(x, y, size, size);
  };
  drawSquare(padX, padTop + 4, 15);
  drawSquare(W - padX - 15, padTop + 4, 15);
  drawSquare(padX, H - 18 - 15, 15);
  drawSquare(W - padX - 15, H - 18 - 15, 15);

  // Header Typography
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#171717';
  ctx.font = `800 ${isBn ? 19.5 : 16}px ${FONT_MAIN}`;
  ctx.fillText(
    isBn
      ? 'মাধ্যমিক ও উচ্চমাধ্যমিক শিক্ষাবোর্ড'
      : 'BOARD OF INTERMEDIATE AND SECONDARY EDUCATION',
    W / 2,
    padTop + 10
  );

  // Exam & Year Boxes (2/২, 0/০ pre-filled + last 2 digits entered by student)
  ctx.font = `700 ${isBn ? 12.5 : 11.5}px ${FONT_MAIN}`;
  const examLabel = isBn ? 'এস.এস.সি./এইচ.এস.সি. পরীক্ষা-' : 'S.S.C. / H.S.C. EXAMINATION -';
  const labelW = ctx.measureText(examLabel).width;
  const boxesW = 18 * 4;
  const totalExamLineW = labelW + 6 + boxesW;
  const examStartX = (W - totalExamLineW) / 2;
  ctx.textAlign = 'left';
  ctx.fillText(examLabel, examStartX, padTop + 31);

  const boxStartX = examStartX + labelW + 6;
  const boxY = padTop + 22;
  const yearDigits = [
    isBn ? '২' : '2',
    isBn ? '০' : '0',
    metadata.yearTail[0] ? toLocalizedNumber(metadata.yearTail[0], lang) : '',
    metadata.yearTail[1] ? toLocalizedNumber(metadata.yearTail[1], lang) : '',
  ];
  ctx.strokeStyle = '#262626';
  ctx.lineWidth = 1;
  ctx.strokeRect(boxStartX, boxY, boxesW, 18);
  yearDigits.forEach((d, idx) => {
    const bx = boxStartX + idx * 18;
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(bx, boxY);
      ctx.lineTo(bx, boxY + 18);
      ctx.stroke();
    }
    if (d) {
      ctx.textAlign = 'center';
      ctx.font = `700 11px ${FONT_MAIN}`;
      ctx.fillText(d, bx + 9, boxY + 9.5);
    }
  });

  ctx.textAlign = 'center';
  ctx.font = `700 ${isBn ? 13.5 : 12.5}px ${FONT_MAIN}`;
  ctx.fillText(
    isBn ? 'নৈর্ব্যক্তিক অভীক্ষার উত্তরপত্র' : 'OBJECTIVE (MCQ) ANSWER SHEET',
    W / 2,
    padTop + 53
  );

  // Magenta Banner & Instruction Box aligned flush with Columns 1..3 (x = 56..692)
  const bannerX = padX + 28;
  const bannerW = W - padX - bannerX; // 636px
  const bannerY = padTop + 66;
  ctx.fillStyle = MAGENTA_PRIMARY;
  ctx.fillRect(bannerX, bannerY, bannerW, 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${isBn ? 10 : 9.5}px ${FONT_MAIN}`;
  ctx.fillText(
    isBn
      ? 'উত্তরপত্রে নির্ধারিত স্থান ব্যতীত কোনো অবাঞ্ছিত দাগ দেয়া বা কোনো কিছু লেখা যাবে না'
      : 'DO NOT MAKE ANY STRAY MARKS OR WRITE ANYTHING OUTSIDE THE DESIGNATED SPACES',
    bannerX + bannerW / 2,
    bannerY + 10.5
  );

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(bannerX, bannerY + 20, bannerW, 20);
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 1;
  ctx.strokeRect(bannerX, bannerY + 20, bannerW, 20);
  ctx.fillStyle = '#171717';
  ctx.font = `700 ${isBn ? 11.5 : 10.5}px ${FONT_MAIN}`;
  ctx.fillText(
    isBn
      ? 'অবশ্যই কালো কালির বল-পয়েন্ট কলম দিয়ে বৃত্ত ভরাট করতে হবে'
      : 'MUST FILL IN THE CIRCLES COMPLETELY WITH A BLACK BALL-POINT PEN',
    bannerX + bannerW / 2,
    bannerY + 30.5
  );

  // Main body spans from y = 138 down to y = 963 (825px full A4 fill)
  const bodyTopY = bannerY + 52; // 138
  const qHeaderH = 30;
  const qRowH = 31.8;
  const bodyTotalH = qHeaderH + 25 * qRowH; // 825px -> ends at 963
  const bodyBottomY = bodyTopY + bodyTotalH;

  // 42 Left Timing Marks spanning full body height
  ctx.fillStyle = '#262626';
  const markSpan = bodyBottomY - bodyTopY - 12;
  for (let i = 0; i < 42; i++) {
    const my = bodyTopY + 4 + (i * markSpan) / 41;
    ctx.fillRect(padX, my, 15, 4.5);
  }

  // Helper to draw a bubble
  const drawBubble = (
    cx: number,
    cy: number,
    r: number,
    label: string,
    isFilled: boolean,
    ringColor?: string,
    missedFill?: boolean
  ) => {
    if (ringColor) {
      ctx.beginPath();
      ctx.arc(cx, cy, r + 2.5, 0, Math.PI * 2);
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    if (isFilled) {
      ctx.fillStyle = '#141414';
      ctx.fill();
      ctx.strokeStyle = '#141414';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    } else if (missedFill) {
      ctx.fillStyle = '#d1fae5';
      ctx.fill();
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = PINK_BORDER;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    if (!isFilled) {
      ctx.fillStyle = missedFill ? '#065f46' : '#C24687';
      ctx.font = `700 ${r >= 5.8 ? (isBn ? 7.2 : 6.8) : isBn ? 6.6 : 6.2}px ${FONT_MAIN}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, cy + 0.4);
    }
  };

  // Question Columns (1-25 & 26-50)
  const drawQuestionColumn = (startX: number, startQ: number, endQ: number) => {
    const colW = 142;
    const numW = 30;

    // Header
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(startX, bodyTopY, colW, qHeaderH);
    ctx.fillStyle = '#171717';
    ctx.textAlign = 'center';
    ctx.font = `700 7.5px ${FONT_MAIN}`;
    ctx.fillText(isBn ? 'প্রশ্ন' : 'Q.', startX + numW / 2, bodyTopY + 10.5);
    ctx.fillText(isBn ? 'নম্বর' : 'No.', startX + numW / 2, bodyTopY + 20);
    ctx.font = `700 11px ${FONT_MAIN}`;
    ctx.fillText(isBn ? 'উত্তর' : 'Answer', startX + numW + (colW - numW) / 2, bodyTopY + 15.5);

    // Rows
    for (let i = 0; i <= endQ - startQ; i++) {
      const qNo = startQ + i;
      const ry = bodyTopY + qHeaderH + i * qRowH;
      const isPink = i % 2 === 0;

      // Number cell
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(startX, ry, numW, qRowH);
      ctx.fillStyle = '#171717';
      ctx.textAlign = 'right';
      ctx.font = `700 10.5px ${FONT_MAIN}`;
      ctx.fillText(toLocalizedNumber(qNo, lang), startX + numW - 6, ry + qRowH / 2 + 0.5);

      // Bubbles cell
      ctx.fillStyle = isPink ? PINK_STRIPE : '#FFFFFF';
      ctx.fillRect(startX + numW, ry, colW - numW, qRowH);

      // Row divider
      if (i > 0) {
        ctx.strokeStyle = '#F0B6D4';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(startX, ry);
        ctx.lineTo(startX + colW, ry);
        ctx.stroke();
      }

      const studentChoice = answers[qNo] ?? null;
      const keyChoice = correctAnswers[qNo];
      const isActiveInKey = keyChoice !== undefined;

      const bubbleAreaW = colW - numW;
      const spacing = bubbleAreaW / 4;
      ([0, 1, 2, 3] as OptionIndex[]).forEach((optIdx) => {
        const cx = startX + numW + spacing * (optIdx + 0.5);
        const cy = ry + qRowH / 2;
        const isFilled = studentChoice === optIdx;
        const isCorrectOption = isActiveInKey && keyChoice === optIdx;
        const isWrongFill = mode === 'result' && isFilled && isActiveInKey && !isCorrectOption;
        const isCorrectFill = mode === 'result' && isFilled && isCorrectOption;
        const isMissedCorrect = mode === 'result' && !isFilled && isCorrectOption;

        const ringColor = isCorrectFill
          ? '#059669'
          : isWrongFill
          ? '#dc2626'
          : isMissedCorrect
          ? '#059669'
          : undefined;

        drawBubble(cx, cy, 6, letters[optIdx], isFilled, ringColor, isMissedCorrect);
      });

      if (mode === 'result' && isActiveInKey) {
        ctx.textAlign = 'left';
        ctx.font = `700 9px ${FONT_MAIN}`;
        if (studentChoice === keyChoice) {
          ctx.fillStyle = '#059669';
          ctx.fillText('✓', startX + colW + 3, ry + qRowH / 2 + 0.5);
        } else if (studentChoice === null) {
          ctx.fillStyle = '#d97706';
          ctx.fillText('•', startX + colW + 3, ry + qRowH / 2 + 0.5);
        } else {
          ctx.fillStyle = '#dc2626';
          ctx.fillText('✗', startX + colW + 3, ry + qRowH / 2 + 0.5);
        }
      }
    }

    // Outer & column borders
    ctx.strokeStyle = PINK_BORDER;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(startX, bodyTopY, colW, bodyTotalH);
    ctx.beginPath();
    ctx.moveTo(startX + numW, bodyTopY);
    ctx.lineTo(startX + numW, bodyBottomY);
    ctx.moveTo(startX, bodyTopY + qHeaderH);
    ctx.lineTo(startX + colW, bodyTopY + qHeaderH);
    ctx.stroke();
  };

  const col1X = padX + 28;
  const col2X = col1X + 142 + 14;
  const col3X = col2X + 142 + 14;
  const col3RightX = W - padX; // 692, flush with banner & bottom right corner mark

  drawQuestionColumn(col1X, 1, 25);
  drawQuestionColumn(col2X, 26, 50);

  // Helper for Digit Grids (Roll, Registration, Subject Code) with zero gap between boxes & bubbles
  const drawDigitGrid = (
    x: number,
    y: number,
    title: string,
    cols: number,
    values: (number | null)[],
    maxDigitPerCol?: (c: number) => number
  ) => {
    const colW = 22;
    const totalW = cols * colW;
    const headerH = 21;
    const boxH = 21;

    // Header + boxes
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, totalW, headerH + boxH);
    ctx.strokeStyle = PINK_BORDER;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x, y, totalW, headerH + boxH);

    ctx.beginPath();
    ctx.moveTo(x, y + headerH);
    ctx.lineTo(x + totalW, y + headerH);
    ctx.stroke();

    ctx.fillStyle = '#171717';
    ctx.textAlign = 'center';
    ctx.font = `700 ${isBn ? 10 : 9.5}px ${FONT_MAIN}`;
    ctx.fillText(title, x + totalW / 2, y + headerH / 2 + 0.5);

    for (let c = 0; c < cols; c++) {
      const bx = x + c * colW;
      if (c > 0) {
        ctx.beginPath();
        ctx.moveTo(bx, y + headerH);
        ctx.lineTo(bx, y + headerH + boxH);
        ctx.strokeStyle = PINK_BORDER;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      const val = values[c];
      if (val !== null) {
        ctx.fillStyle = '#171717';
        ctx.font = `700 11px ${FONT_MAIN}`;
        ctx.fillText(toLocalizedNumber(val, lang), bx + colW / 2, y + headerH + boxH / 2 + 0.5);
      }
    }

    // Bubbles attached flush (zero gap) to the bottom of boxes (10.5px diameter, 9.5px gap, 7px padding)
    const gridY = y + headerH + boxH;
    const bubbleD = 10.5;
    const bubbleGap = 9.5;
    for (let c = 0; c < cols; c++) {
      const maxD = maxDigitPerCol ? maxDigitPerCol(c) : 9;
      const count = maxD + 1;
      const colH = maxD === 9 ? 206 : count * bubbleD + (count - 1) * bubbleGap + 14;
      const cx0 = x + c * colW;
      ctx.fillStyle = c % 2 === 0 ? PINK_STRIPE : '#FFFFFF';
      ctx.fillRect(cx0, gridY, colW, colH);
      ctx.strokeStyle = PINK_BORDER;
      ctx.lineWidth = 1;
      ctx.strokeRect(cx0, gridY, colW, colH);

      for (let d = 0; d <= maxD; d++) {
        const bCx = cx0 + colW / 2;
        const bCy = gridY + 7 + bubbleD / 2 + d * (bubbleD + bubbleGap);
        drawBubble(bCx, bCy, bubbleD / 2, toLocalizedNumber(d, lang), values[c] === d);
      }
    }
  };

  // Upper Block in Col 3: exact 248px height across Roll, Set/Marks, Invigilator
  drawDigitGrid(col3X, bodyTopY, isBn ? 'রোল নম্বর' : 'Roll Number', 6, metadata.roll);

  const setColX = col3X + 6 * 22 + 14;
  const setBoxW = 62;
  const setInnerW = 22;

  // Set Code header (21px)
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(setColX, bodyTopY, setBoxW, 21);
  ctx.strokeStyle = PINK_BORDER;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(setColX, bodyTopY, setBoxW, 21);
  ctx.fillStyle = '#171717';
  ctx.textAlign = 'center';
  ctx.font = `700 ${isBn ? 10 : 9.5}px ${FONT_MAIN}`;
  ctx.fillText(isBn ? 'সেট কোড' : 'Set Code', setColX + setBoxW / 2, bodyTopY + 11);

  // Set code display box attached flush to header
  const setInnerX = setColX + (setBoxW - setInnerW) / 2;
  const setDispY = bodyTopY + 21;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(setInnerX, setDispY, setInnerW, 21);
  ctx.strokeRect(setInnerX, setDispY, setInnerW, 21);
  if (metadata.setCode !== null) {
    ctx.fillStyle = '#171717';
    ctx.font = `700 11px ${FONT_MAIN}`;
    ctx.fillText(letters[metadata.setCode], setInnerX + setInnerW / 2, setDispY + 11);
  }

  // Set code 4 bubbles attached flush to box (89px height, 10.5px diameter)
  const setGridY = setDispY + 21;
  const setGridH = 89;
  ctx.fillStyle = PINK_STRIPE;
  ctx.fillRect(setInnerX, setGridY, setInnerW, setGridH);
  ctx.strokeStyle = PINK_BORDER;
  ctx.lineWidth = 1;
  ctx.strokeRect(setInnerX, setGridY, setInnerW, setGridH);
  ([0, 1, 2, 3] as OptionIndex[]).forEach((optIdx) => {
    const bCy = setGridY + 7 + 5.25 + optIdx * (10.5 + 11);
    drawBubble(setInnerX + setInnerW / 2, bCy, 5.25, letters[optIdx], metadata.setCode === optIdx);
  });

  // Marks Obtained Box (105px height -> 21 + 21 + 89 + 12 + 105 = 248px)
  const marksY = setGridY + setGridH + 12;
  const marksH = 105;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(setColX, marksY, setBoxW, marksH);
  ctx.strokeStyle = PINK_BORDER;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(setColX, marksY, setBoxW, marksH);
  ctx.beginPath();
  ctx.moveTo(setColX + setBoxW - 18, marksY);
  ctx.lineTo(setColX + setBoxW - 18, marksY + marksH);
  ctx.stroke();

  ctx.save();
  ctx.translate(setColX + setBoxW - 9, marksY + marksH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#171717';
  ctx.textAlign = 'center';
  ctx.font = `700 ${isBn ? 9.5 : 8.5}px ${FONT_MAIN}`;
  ctx.fillText(isBn ? 'প্রাপ্ত নম্বর' : 'Marks Obtained', 0, 0);
  ctx.restore();

  if (mode === 'result' && evaluation) {
    const scoreAreaCx = setColX + (setBoxW - 18) / 2;
    const scoreAreaCy = marksY + marksH / 2;
    ctx.fillStyle = '#b91c1c';
    ctx.textAlign = 'center';
    if (evaluation.isExpelled) {
      ctx.font = `800 7.5px ${FONT_MAIN}`;
      ctx.fillText(isBn ? 'বহিষ্কৃত' : 'EXPELLED', scoreAreaCx, scoreAreaCy - 22);
    }
    ctx.font = `800 13px ${FONT_MAIN}`;
    ctx.fillText(toLocalizedNumber(evaluation.netScore, lang), scoreAreaCx, scoreAreaCy - 8);
    ctx.fillRect(scoreAreaCx - 12, scoreAreaCy, 24, 1);
    ctx.font = `700 10px ${FONT_MAIN}`;
    ctx.fillText(toLocalizedNumber(evaluation.totalActive, lang), scoreAreaCx, scoreAreaCy + 10);
  }

  // Invigilator Box (flush right at col3RightX, 248px height, vertical divider line like Marks Obtained)
  const invX = setColX + setBoxW + 14;
  const invW = col3RightX - invX;
  const invH = 248;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(invX, bodyTopY, invW, invH);
  ctx.strokeStyle = PINK_BORDER;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(invX, bodyTopY, invW, invH);
  ctx.beginPath();
  ctx.moveTo(invX + invW - 20, bodyTopY);
  ctx.lineTo(invX + invW - 20, bodyTopY + invH);
  ctx.stroke();

  ctx.save();
  ctx.translate(invX + invW - 10, bodyTopY + invH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#171717';
  ctx.textAlign = 'center';
  ctx.font = `700 ${isBn ? 9.5 : 8.5}px ${FONT_MAIN}`;
  ctx.fillText(
    isBn ? 'কক্ষ প্রত্যবেক্ষকের স্বাক্ষর ও তারিখ' : "Invigilator's Signature & Date",
    0,
    0
  );
  ctx.restore();

  if (metadata.invigilatorSign.trim()) {
    ctx.save();
    ctx.translate(invX + (invW - 20) / 2, bodyTopY + invH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#374151';
    ctx.textAlign = 'center';
    ctx.font = `500 9px ${FONT_MAIN}`;
    ctx.fillText(metadata.invigilatorSign.trim().slice(0, 32), 0, 0);
    ctx.restore();
  }

  // Middle Block: Registration Number (220px) + Subject Code (66px) flush left & right
  const midY = bodyTopY + 248 + 34;
  drawDigitGrid(
    col3X,
    midY,
    isBn ? 'রেজিস্ট্রেশন নম্বর' : 'Registration Number',
    10,
    metadata.registration
  );
  const subjX = col3RightX - 3 * 22;
  drawDigitGrid(
    subjX,
    midY,
    isBn ? 'বিষয় কোড' : 'Subject Code',
    3,
    metadata.subjectCode,
    (c) => (c === 0 ? 3 : 9)
  );

  // Lower Block: Rules & Instructions filling cleanly to bodyBottomY
  const rulesTopY = midY + 282;
  const col3MaxW = col3RightX - col3X - 8;
  const col3Center = col3X + (col3RightX - col3X) / 2;

  const drawWrappedText = (
    text: string,
    x: number,
    startY: number,
    maxW: number,
    lineH: number
  ): number => {
    const words = text.split(' ');
    let line = '';
    let y = startY;
    for (let i = 0; i < words.length; i++) {
      const testLine = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(testLine).width > maxW && line) {
        ctx.fillText(line, x, y);
        line = words[i];
        y += lineH;
      } else {
        line = testLine;
      }
    }
    if (line) {
      ctx.fillText(line, x, y);
      y += lineH;
    }
    return y;
  };

  ctx.fillStyle = MAGENTA_PRIMARY;
  ctx.textAlign = 'center';
  ctx.font = `700 ${isBn ? 10 : 9.5}px ${FONT_MAIN}`;
  ctx.fillText(
    isBn
      ? '(বি.দ্র. কোনো প্রকার সীলমোহর দেয়া নিষেধ)'
      : '(N.B. No kind of seal or stamp is permitted on this sheet)',
    col3Center,
    rulesTopY
  );

  ctx.fillStyle = MAGENTA_PRIMARY;
  ctx.fillRect(col3Center - 52, rulesTopY + 13, 104, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 10.5px ${FONT_MAIN}`;
  ctx.fillText(isBn ? 'নিয়মাবলি:' : 'INSTRUCTIONS:', col3Center, rulesTopY + 22.5);

  const ruleTextX = col3X + 4;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#171717';
  ctx.font = `500 9.2px ${FONT_MAIN}`;
  let curY = drawWrappedText(
    isBn
      ? '১। বৃত্তাকার ঘরগুলো এমনভাবে ভরাট করতে হবে যাতে ভিতরের লেখাটি দেখা না যায়।'
      : '1. Fill each circle completely so that the letter or digit inside is no longer visible.',
    ruleTextX,
    rulesTopY + 46,
    col3MaxW,
    13
  );

  // Correct vs Wrong Illustration
  const illY = curY + 8;
  ctx.font = `700 9.2px ${FONT_MAIN}`;
  ctx.fillText(isBn ? 'সঠিক পদ্ধতি' : 'Correct Method', ruleTextX + 6, illY);
  ctx.beginPath();
  ctx.arc(ruleTextX + (isBn ? 76 : 86), illY, 6, 0, Math.PI * 2);
  ctx.fillStyle = '#171717';
  ctx.fill();

  ctx.fillText(isBn ? 'ভুল পদ্ধতি' : 'Wrong Method', ruleTextX + (isBn ? 104 : 110), illY);
  const wrongBase = isBn ? 168 : 188;
  const wrongCx = [
    ruleTextX + wrongBase,
    ruleTextX + wrongBase + 19,
    ruleTextX + wrongBase + 38,
    ruleTextX + wrongBase + 57,
  ];
  wrongCx.forEach((wx, idx) => {
    ctx.beginPath();
    ctx.arc(wx, illY, 6, 0, Math.PI * 2);
    ctx.strokeStyle = '#374151';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#171717';
    ctx.textAlign = 'center';
    if (idx === 0) {
      ctx.beginPath();
      ctx.arc(wx, illY, 1.9, 0, Math.PI * 2);
      ctx.fill();
    } else if (idx === 1) {
      ctx.font = `700 7.5px ${FONT_MAIN}`;
      ctx.fillText('♥', wx, illY + 0.5);
    } else if (idx === 2) {
      ctx.font = `700 8px ${FONT_MAIN}`;
      ctx.fillText('✓', wx, illY + 0.5);
    } else {
      ctx.font = `700 8px ${FONT_MAIN}`;
      ctx.fillText('✕', wx, illY + 0.5);
    }
  });

  ctx.textAlign = 'left';
  ctx.fillStyle = '#171717';
  ctx.font = `500 9.2px ${FONT_MAIN}`;
  curY = illY + 21;
  curY =
    drawWrappedText(
      isBn
        ? '২। বৃত্তাকার ঘরগুলো অবশ্যই কালো কালির বল-পয়েন্ট কলম দিয়ে ভরাট করতে হবে।'
        : '2. Circles must be filled strictly with a black ink ball-point pen.',
      ruleTextX,
      curY,
      col3MaxW,
      13
    ) + 5;
  curY =
    drawWrappedText(
      isBn
        ? '৩। উত্তরপত্রে কোনো অবাঞ্ছিত দাগ দেয়া এবং ভাঁজ করা যাবে না।'
        : '3. Do not make stray marks or fold the answer sheet.',
      ruleTextX,
      curY,
      col3MaxW,
      13
    ) + 5;
  curY =
    drawWrappedText(
      isBn
        ? '৪। পরীক্ষার পরিচ্ছন্ন ও ভাঁজবিহীন উত্তরপত্র মেশিনে মূল্যায়নের জন্য অপরিহার্য।'
        : '4. A clean, unfolded answer sheet is essential for machine evaluation.',
      ruleTextX,
      curY,
      col3MaxW,
      13
    ) + 5;
  curY =
    drawWrappedText(
      isBn
        ? '৫। সেট কোড না লিখলে / বৃত্ত ভরাট না করলে উত্তরপত্র বাতিল হবে।'
        : '5. Failure to write or bubble the Set Code will result in cancellation.',
      ruleTextX,
      curY,
      col3MaxW,
      13
    ) + 12;

  ctx.fillStyle = MAGENTA_PRIMARY;
  ctx.textAlign = 'center';
  ctx.font = `700 8.8px ${FONT_MAIN}`;
  ctx.fillText(
    isBn
      ? 'জমা দেয়ার পূর্বে রোল নম্বর, রেজিস্ট্রেশন নম্বর ও সেট কোড যাচাই করুন।'
      : 'Verify Roll Number, Registration Number & Set Code before submission.',
    col3Center,
    Math.min(curY + 4, bodyBottomY - 12)
  );

  // Side vertical form serial number
  ctx.save();
  ctx.translate(W - 14, H - 70);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#737373';
  ctx.font = '500 7px monospace';
  ctx.fillText('10128891', 0, 0);
  ctx.restore();

  return canvas;
}

export async function downloadOmrSheetPng({
  filename = 'SSC_OMR_Sheet.png',
  ...params
}: ExportOmrParams): Promise<void> {
  const canvas = await renderOmrSheetCanvas(params);
  if (!canvas) return;
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.download = filename;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function downloadOmrSheetPdf({
  filename = 'SSC_OMR_Sheet.pdf',
  ...params
}: ExportOmrParams): Promise<void> {
  const canvas = await renderOmrSheetCanvas(params);
  if (!canvas) return;
  const dataUrl = canvas.toDataURL('image/png', 1.0);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  doc.addImage(dataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

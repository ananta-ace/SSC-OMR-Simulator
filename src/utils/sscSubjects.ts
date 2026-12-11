import { OmrLanguage, toLocalizedNumber } from './omr';

export type SscGroup =
  | 'compulsory'
  | 'science'
  | 'business'
  | 'humanities'
  | 'elective';

export interface SscSubject {
  code: string; // 3-digit string e.g. '101'
  digits: [number, number, number];
  group: SscGroup;
  nameBn: string;
  paperBn: string;
  nameEn: string;
  paperEn: string;
}

export const SSC_GROUP_LABELS: Record<SscGroup, { bn: string; en: string }> = {
  compulsory: {
    bn: 'আবশ্যিক বিষয় (Compulsory)',
    en: 'Compulsory Subjects',
  },
  science: {
    bn: 'বিজ্ঞান বিভাগ (Science)',
    en: 'Science Group',
  },
  business: {
    bn: 'ব্যবসায় শিক্ষা বিভাগ (Business Studies)',
    en: 'Business Studies Group',
  },
  humanities: {
    bn: 'মানবিক বিভাগ (Humanities)',
    en: 'Humanities Group',
  },
  elective: {
    bn: 'ঐচ্ছিক / ৪র্থ বিষয় (Optional / Elective)',
    en: 'Optional / 4th Subjects',
  },
};

export const SSC_SUBJECTS: SscSubject[] = [
  // Compulsory Subjects
  {
    code: '101',
    digits: [1, 0, 1],
    group: 'compulsory',
    nameBn: 'বাংলা',
    paperBn: 'প্রথম পত্র',
    nameEn: 'Bangla',
    paperEn: 'First Paper',
  },
  {
    code: '102',
    digits: [1, 0, 2],
    group: 'compulsory',
    nameBn: 'বাংলা',
    paperBn: 'দ্বিতীয় পত্র',
    nameEn: 'Bangla',
    paperEn: 'Second Paper',
  },
  {
    code: '107',
    digits: [1, 0, 7],
    group: 'compulsory',
    nameBn: 'ইংরেজি',
    paperBn: 'প্রথম পত্র',
    nameEn: 'English',
    paperEn: 'First Paper',
  },
  {
    code: '108',
    digits: [1, 0, 8],
    group: 'compulsory',
    nameBn: 'ইংরেজি',
    paperBn: 'দ্বিতীয় পত্র',
    nameEn: 'English',
    paperEn: 'Second Paper',
  },
  {
    code: '109',
    digits: [1, 0, 9],
    group: 'compulsory',
    nameBn: 'গণিত',
    paperBn: '',
    nameEn: 'Mathematics',
    paperEn: '',
  },
  {
    code: '111',
    digits: [1, 1, 1],
    group: 'compulsory',
    nameBn: 'ইসলাম ও নৈতিক শিক্ষা',
    paperBn: '',
    nameEn: 'Islam and Moral Education',
    paperEn: '',
  },
  {
    code: '112',
    digits: [1, 1, 2],
    group: 'compulsory',
    nameBn: 'হিন্দুধর্ম ও নৈতিক শিক্ষা',
    paperBn: '',
    nameEn: 'Hindu Religion and Moral Education',
    paperEn: '',
  },
  {
    code: '113',
    digits: [1, 1, 3],
    group: 'compulsory',
    nameBn: 'বৌদ্ধধর্ম ও নৈতিক শিক্ষা',
    paperBn: '',
    nameEn: 'Buddhist Religion and Moral Education',
    paperEn: '',
  },
  {
    code: '114',
    digits: [1, 1, 4],
    group: 'compulsory',
    nameBn: 'খ্রিস্টধর্ম ও নৈতিক শিক্ষা',
    paperBn: '',
    nameEn: 'Christian Religion and Moral Education',
    paperEn: '',
  },
  {
    code: '150',
    digits: [1, 5, 0],
    group: 'compulsory',
    nameBn: 'বাংলাদেশ ও বিশ্বপরিচয়',
    paperBn: '',
    nameEn: 'Bangladesh and Global Studies',
    paperEn: '',
  },
  {
    code: '127',
    digits: [1, 2, 7],
    group: 'compulsory',
    nameBn: 'বিজ্ঞান',
    paperBn: '',
    nameEn: 'General Science',
    paperEn: '',
  },
  {
    code: '154',
    digits: [1, 5, 4],
    group: 'compulsory',
    nameBn: 'তথ্য ও যোগাযোগ প্রযুক্তি',
    paperBn: '',
    nameEn: 'Information and Communication Technology (ICT)',
    paperEn: '',
  },
  {
    code: '147',
    digits: [1, 4, 7],
    group: 'compulsory',
    nameBn: 'শারীরিক শিক্ষা, স্বাস্থ্যবিজ্ঞান ও খেলাধুলা',
    paperBn: '',
    nameEn: 'Physical Education, Health & Sports',
    paperEn: '',
  },
  {
    code: '156',
    digits: [1, 5, 6],
    group: 'compulsory',
    nameBn: 'ক্যারিয়ার শিক্ষা',
    paperBn: '',
    nameEn: 'Career Education',
    paperEn: '',
  },

  // Science Group
  {
    code: '136',
    digits: [1, 3, 6],
    group: 'science',
    nameBn: 'পদার্থবিজ্ঞান',
    paperBn: '',
    nameEn: 'Physics',
    paperEn: '',
  },
  {
    code: '137',
    digits: [1, 3, 7],
    group: 'science',
    nameBn: 'রসায়ন',
    paperBn: '',
    nameEn: 'Chemistry',
    paperEn: '',
  },
  {
    code: '138',
    digits: [1, 3, 8],
    group: 'science',
    nameBn: 'জীববিজ্ঞান',
    paperBn: '',
    nameEn: 'Biology',
    paperEn: '',
  },
  {
    code: '126',
    digits: [1, 2, 6],
    group: 'science',
    nameBn: 'উচ্চতর গণিত',
    paperBn: '',
    nameEn: 'Higher Mathematics',
    paperEn: '',
  },

  // Business Studies Group
  {
    code: '146',
    digits: [1, 4, 6],
    group: 'business',
    nameBn: 'হিসাববিজ্ঞান',
    paperBn: '',
    nameEn: 'Accounting',
    paperEn: '',
  },
  {
    code: '143',
    digits: [1, 4, 3],
    group: 'business',
    nameBn: 'ব্যবসায় উদ্যোগ',
    paperBn: '',
    nameEn: 'Business Entrepreneurship',
    paperEn: '',
  },
  {
    code: '152',
    digits: [1, 5, 2],
    group: 'business',
    nameBn: 'ফিন্যান্স ও ব্যাংকিং',
    paperBn: '',
    nameEn: 'Finance and Banking',
    paperEn: '',
  },

  // Humanities Group
  {
    code: '153',
    digits: [1, 5, 3],
    group: 'humanities',
    nameBn: 'বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা',
    paperBn: '',
    nameEn: 'History of Bangladesh and World Civilization',
    paperEn: '',
  },
  {
    code: '110',
    digits: [1, 1, 0],
    group: 'humanities',
    nameBn: 'ভূগোল ও পরিবেশ',
    paperBn: '',
    nameEn: 'Geography and Environment',
    paperEn: '',
  },
  {
    code: '140',
    digits: [1, 4, 0],
    group: 'humanities',
    nameBn: 'পৌরনীতি ও নাগরিকতা',
    paperBn: '',
    nameEn: 'Civics and Citizenship',
    paperEn: '',
  },
  {
    code: '141',
    digits: [1, 4, 1],
    group: 'humanities',
    nameBn: 'অর্থনীতি',
    paperBn: '',
    nameEn: 'Economics',
    paperEn: '',
  },

  // Optional / Elective Subjects
  {
    code: '134',
    digits: [1, 3, 4],
    group: 'elective',
    nameBn: 'কৃষি শিক্ষা',
    paperBn: '',
    nameEn: 'Agriculture Studies',
    paperEn: '',
  },
  {
    code: '151',
    digits: [1, 5, 1],
    group: 'elective',
    nameBn: 'গার্হস্থ্য বিজ্ঞান',
    paperBn: '',
    nameEn: 'Home Science',
    paperEn: '',
  },
  {
    code: '148',
    digits: [1, 4, 8],
    group: 'elective',
    nameBn: 'চারু ও কারুকলা',
    paperBn: '',
    nameEn: 'Arts and Crafts',
    paperEn: '',
  },
  {
    code: '149',
    digits: [1, 4, 9],
    group: 'elective',
    nameBn: 'সংগীত',
    paperBn: '',
    nameEn: 'Music',
    paperEn: '',
  },
];

export function findSscSubjectByCode(code?: string | null): SscSubject | undefined {
  if (!code) return undefined;
  return SSC_SUBJECTS.find((s) => s.code === code);
}

export function formatSscSubjectOptionLabel(
  subject: SscSubject,
  lang: OmrLanguage
): string {
  if (lang === 'bn') {
    const codeStr = toLocalizedNumber(subject.code, 'bn');
    const paperSuffix = subject.paperBn ? ` (${subject.paperBn})` : '';
    return `${codeStr} — ${subject.nameBn}${paperSuffix}`;
  }
  const paperSuffix = subject.paperEn ? ` (${subject.paperEn})` : '';
  return `${subject.code} — ${subject.nameEn}${paperSuffix}`;
}

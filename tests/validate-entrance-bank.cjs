const fs = require('node:fs');
const html = fs.readFileSync('index.html', 'utf8');
if (!html.includes("const options = q.type === 'fill' ? '解答欄：________________' : (Array.isArray(q.options)")) throw new Error('Fill-in questions must export as answer blanks, not multiple-choice options');
const match = html.match(/const DB=(\{[\s\S]*?\}),key=/);
if (!match) throw new Error('Could not locate DB JSON');
const db = JSON.parse(match[1]);
if (!Array.isArray(db.topics) || !db.topics.length) throw new Error('DB.topics must be non-empty');
if (!Array.isArray(db.questions) || !db.questions.length) throw new Error('DB.questions must be non-empty');
const topicNames = new Set(db.topics.map(t => t.name));
if (topicNames.size !== db.topics.length) throw new Error('Topic names must be unique');
const counts = new Map([...topicNames].map(name => [name, 0]));
const prompts = new Set();
const classicalCompletion = db.questions.find(q => String(q.q || '').includes('古文「花咲きぬ」'));
if (!classicalCompletion || classicalCompletion.options?.[classicalCompletion.a] !== '完了の意味を表す。' || !String(classicalCompletion.ex || '').includes('連用形に接続する')) {
  console.error('Classical auxiliary ぬ regression.');
  failures++;
}

const formats = {choice:0, tf:0, fill:0};
const answerPositions = [0,0,0,0];
let passageCount = 0;
let failures = 0;
const semanticRevisionChecks = [
  ['意見文の構成', '主張を示し、その理由と具体例を挙げ、最後に主張をまとめる。'],
  ['五十歩百歩', '多少の違いはあっても、本質的には大きな差がないこと。'],
  ['「弟が本を読む」の「が」', '主語']
];
for (const [promptPart, answerPart] of semanticRevisionChecks) {
  const q = db.questions.find(item => String(item.q || '').includes(promptPart));
  if (!q || !q.options?.[q.a]?.includes(answerPart)) {
    console.error('Semantic-overlap revision missing or answer mismatch: ' + promptPart);
    failures++;
  }
}
const audienceRecall = db.questions.find(q => String(q.q || '').includes('発表後、紗季は'));
if (!audienceRecall || audienceRecall.type !== 'fill' || audienceRecall.answer !== 'みんなの顔' || !audienceRecall.ex.includes('先生のうなずきとは異なる')) {
  console.error('Literature passage recall revision missing or incorrect.');
  failures++;
}
const retiredPrompts = [
  '紗季が発表を続けるきっかけになったのは、先生の',
  '本文の内容を80字以内でまとめるとき',
  '漢文の「温故知新」の意味',
  '「空が静かだ」の「静かだ」の品詞'
];
for (const oldPrompt of retiredPrompts) {
  if (db.questions.some(q => String(q.q || '').includes(oldPrompt))) {
    console.error('Retired overlapping prompt remains: ' + oldPrompt);
    failures++;
  }
}
for (const [index, q] of db.questions.entries()) {
  const where = 'Question #' + (index + 1);
  if (!q || typeof q !== 'object' || Array.isArray(q)) { console.error(where + ': question must be an object'); failures++; continue; }
  if (!topicNames.has(q.topic)) { console.error(where + ': unknown topic: ' + q.topic); failures++; }
  else counts.set(q.topic, counts.get(q.topic) + 1);
  if (typeof q.q !== 'string' || !q.q.trim()) { console.error(where + ': missing prompt'); failures++; }
  const normalized = String(q.q || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (prompts.has(normalized)) { console.error(where + ': duplicate prompt: ' + q.q); failures++; }
  prompts.add(normalized);
  if (!['基礎', '標準', '応用'].includes(q.difficulty)) { console.error(where + ': difficulty must be 基礎, 標準, or 応用'); failures++; }
  const statedAnswer = String(q.ex || '').match(/正解は([A-D])/);
  if (statedAnswer && Number(q.a) !== statedAnswer[1].charCodeAt(0) - 65) { console.error(where + ': explanation answer label does not match answer index'); failures++; }
  const type = q.type || 'choice';
  if (!Object.hasOwn(formats, type)) { console.error(where + ': unsupported type ' + type); failures++; }
  else formats[type]++;
  if (type === 'choice') {
    if (!Array.isArray(q.options) || q.options.length !== 4 || q.options.some(v => typeof v !== 'string' || !v.trim())) { console.error(where + ': choice must have four options'); failures++; }
    if (Array.isArray(q.options) && new Set(q.options.map(v => String(v).normalize('NFKC').replace(/\s+/g, '').toLowerCase())).size !== q.options.length) { console.error(where + ': choice options must be unique'); failures++; }
    if (!Number.isInteger(q.a) || !Array.isArray(q.options) || q.a < 0 || q.a >= q.options.length) { console.error(where + ': invalid choice answer index'); failures++; }
    else answerPositions[q.a]++;
  } else if (type === 'tf') {
    if (!Array.isArray(q.options) || q.options.length !== 2 || q.options.some(v => typeof v !== 'string' || !v.trim())) { console.error(where + ': true/false must have two options'); failures++; }
    if (![0,1].includes(q.a)) { console.error(where + ': true/false answer must be 0 or 1'); failures++; }
  } else if (type === 'fill') {
    if (typeof q.answer !== 'string' || !q.answer.trim() || !Array.isArray(q.answers) || !q.answers.length) { console.error(where + ': fill needs an answer and accepted answers'); failures++; }
    else if (!q.answers.some(value => String(value).normalize('NFKC').replace(/\s+/g, '').toLowerCase() === q.answer.normalize('NFKC').replace(/\s+/g, '').toLowerCase())) { console.error(where + ': canonical fill answer must be included in accepted answers'); failures++; }
  }
  if (q.passage) {
    passageCount++;
    if (typeof q.passage.title !== 'string' || typeof q.passage.text !== 'string' || q.passage.text.trim().length < 100) { console.error(where + ': passage must contain at least 100 characters'); failures++; }
  }
  if (typeof q.ex !== 'string' || !q.ex.trim()) { console.error(where + ': missing explanation'); failures++; }
}
for (const topic of db.topics) {
  const count = counts.get(topic.name) || 0;
  if (count < 2) { console.error('Topic "' + topic.name + '" has only ' + count + ' questions; minimum is 2'); failures++; }
}
if (!formats.tf || !formats.fill) { console.error('Both true/false and fill-in questions are required'); failures++; }
if (passageCount < 6) { console.error('At least six passage-linked questions are required'); failures++; }
const nonzero = answerPositions.filter(n => n > 0);
if (nonzero.length < 3 || Math.max(...answerPositions) - Math.min(...answerPositions) > 1) {
  console.error('Correct answer positions are not sufficiently balanced: ' + answerPositions.join(','));
  failures++;
}
console.log('Topics: ' + db.topics.length + '; questions: ' + db.questions.length);
const difficultyCounts = db.questions.reduce((counts, q) => { const key = q.difficulty || '(missing)'; counts[key] = (counts[key] || 0) + 1; return counts; }, {});
console.log('Difficulty: ' + JSON.stringify(difficultyCounts));
console.log('Formats: ' + JSON.stringify(formats) + '; passage-linked: ' + passageCount);
console.log('Choice answer positions A-D: ' + answerPositions.join(', '));
for (const [name, count] of counts) console.log(' - ' + name + ': ' + count);
if (failures) { console.error('Entrance-bank validation failed with ' + failures + ' issue(s).'); process.exit(1); }
console.log('Entrance-bank structural validation passed.');

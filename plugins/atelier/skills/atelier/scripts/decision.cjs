'use strict';
// Host-side planning aid. No image provider, model invocation or prompt logging.
// The host resolves language beyond these high-confidence cues and may pass
// explicit names or an intent delta. Never search study notes using a brief.
const catalog = require('./catalog.cjs');
const C = require('./continuity.cjs');
const fold = (s) => s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '');
const escaped = (s) => s.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&');
const separator = /[\s\p{Pd}_'’·]+/gu;
let patterns;
function extract(brief) {
  if (!patterns) {
    // Keep the ID with each pattern. No study files are touched while parsing.
    patterns = catalog.index().flatMap((row) =>
      catalog.labels(row).map((term) => ({
        id: row.id,
        term,
        re: new RegExp(fold(term).split(separator).map(escaped).join("[\\s\\p{Pd}_'’·]+"), 'gu'),
      })),
    );
  }
  const text = fold(brief);
  const hits = [];
  for (const { id, term, re } of patterns) {
    for (const m of text.matchAll(re)) {
      const start = m.index,
        end = start + m[0].length;
      const left = text.slice(0, start),
        right = text.slice(end);
      if (/^[a-z0-9]/.test(m[0]) && /[a-z0-9]$/.test(left)) continue;
      if (/[a-z0-9]$/.test(m[0]) && /^[a-z0-9]/.test(right)) continue;
      // Titles, place names and negative examples are not style requests.
      const clause = left.split(/[。，,;；！？.!?\n]/u).pop();
      if (
        /(?:文字|[红蓝金黑白大]字|写着|印着|写上|只写|书名|叫作?|标注|标题|题名|招牌|文案|字样|text|caption|reads?|title)[^，。]{0,16}[“「『"《']?\s*$/.test(
          clause,
        ) &&
        !/(?:风格|融合|采用|改用|使用|in the style of)\s*$/.test(clause)
      )
        continue;
      if (
        /^[”」"》']?(?:博物馆|美术馆|画展|展览|学院|时期|时代的|建筑(?:门|外|前|内)|一书|这几个字|字样|四个字| museum| gallery)/.test(
          right,
        )
      )
        continue;
      if (
        /(?:不要|不用|别用|不喜欢|排除|避免|取消|不再|去掉|移除|不想|不是|拒绝|舍弃|避开|不采用|without\b|avoid\b|\bno\b|\bnot\b)(?:(?!改用|而用|而是|换成|改成|instead).)*$/u.test(
          clause,
        )
      )
        continue;
      if (/[反非仿新超后前]$/.test(left) && !/^(?:仿|.*模仿)$/.test(clause)) continue;
      hits.push({ start, end, term, id });
    }
  }
  const found = [],
    used = new Set();
  let end = -1;
  for (const hit of hits.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (hit.start < end) continue;
    end = hit.end;
    if (!used.has(hit.id)) {
      used.add(hit.id);
      found.push(hit.term);
    }
  }
  return found;
}
function styles(say, o) {
  const changes = (o.intent || []).filter((r) => r.field === 'style' && r.source === 'user');
  const supplied = changes.filter(C.active).map((r) => r.value);
  if (o.style !== undefined) supplied.push(o.style);
  const queries = changes.length || o.style !== undefined ? supplied.filter(Boolean) : extract(say);
  const { matches, unmatched } = queries.length
    ? catalog.lookup('styles', [queries.join(' × ')], { exact: true })
    : { matches: [], unmatched: [] };
  return { queries, matches, unmatched };
}
function phase(say, revision) {
  const hold =
    /(?:不要|不必|别|先不|不用|无需|不需要|不)(?:急着)?(?:画图?|作画|出图|生图|改图|生成(?:图片?)?)(?=[\s，。；,;！!？?]|$)|\b(?:do not|don't) (?:generate|draw|edit)\b/i.test(
      say,
    );
  const ideas =
    /(?:先|给我|帮我想|只给|推荐|备选).{0,12}(?:思路|方案|方向|建议|点子|做法|想法)|(?:推荐|备选|几种).{0,6}风格|探索一下|怎么选风格|brainstorm|(?:some|suggest|a few|other) (?:\d+(?:[-–]\d+)? )?(?:ideas|options|directions)/i.test(
      say,
    );
  const unsure =
    /不知(?:道)?(?:该|要|怎么|选|画)|不(?:太)?确定(?!的?(?:感|情绪|氛围|气氛|状态))|没(?:有)?想好|拿不准|没(?:有)?方向|(?:方向|风格).{0,5}(?:怎么选|没定)|\b(?:unsure|not sure)\b/i.test(
      say,
    );
  const delegated =
    /你(?:来|自行|自己)?(?:定|决定|选|挑|安排|发挥|看着办)|交给你|直接(?:画|生成|做|出图)|自由发挥|up to you|you (?:choose|decide)|go ahead and (?:make|draw|generate)/i.test(
      say,
    );
  if ((ideas || unsure) && (!delegated || hold)) return 'explore';
  if (
    hold ||
    /只想请教|修改意见|先.{0,5}提案|只(?:谈|问|比较|介绍|讨论|要建议|要提示词|想要一段提示词)/.test(say)
  )
    return 'consult';
  if (
    !delegated &&
    /^(?:请|帮我|能否)?(?:比较|介绍|分析|查询|列出|解释|有哪些|有多少|哪些|compare\b|list\b|what (?:are|is)|how (?:do|can) i)|(?:自带|内置).{0,8}(?:哪些|多少)/i.test(
      say,
    ) &&
    !/(?:然后|接着|再|并)(?:帮我)?(?:画|生成|创作)/.test(say)
  )
    return 'consult';
  return revision ? 'revise' : 'create';
}
const boundary =
  /(?:框|圈|选区|蒙版)(?:以)?外.{0,8}(?:不动|不变|不改|保持|不要)|只(?:改|动|在|修改|限|把)?(?:圈|框|选区|蒙版)(?:内|里|中)|只改这里|outside (?:the )?(?:mask|selection)/i;
const whole =
  /全图|全画面|整个画面|整幅|整张|整体(?:改|换|调|转|重|风格)|\b(?:whole|entire) (?:image|scene|picture)\b|\brestyle\b/i;
const local =
  /局部|圈出|框出|标记的|只(?:给|改|把|将|换|动|修改)|其(?:余|他).{0,10}(?:保持|别动|不改|不动|不变)|\bonly\b/i;
const precise =
  /字号|标题.{0,8}(?:换|改|移|调)|文字.{0,8}(?:换|改|移|调)|字距|字重|字体|移动|挪动|[上下左右]移|旋转|缩放|缩小|放大|宽度|高度|半径|不透明度|饱和度|亮度|对比度|灰度|提亮|调暗|虚化|模糊|调色|角度|颜色改|#[0-9a-f]{6}|(?:调|改|换|设|染|涂)(?:为|成).{0,6}色|恢复(?:到|第|图层)|还原|撤销|重做|\b(?:move|resize|rotate|saturation|brightness|contrast|opacity|recolor|undo|redo)\b/i;
const lettering = /(?:标题|文字|题名|文案|字样|文本).{0,10}(?:换|改|移|调)|\b(?:title|text|lettering)\b/i;
const tone =
  /颜色|#[0-9a-f]{6}|(?:调|改|换|设|染|涂)(?:为|成).{0,6}色|饱和度|亮度|对比度|灰度|提亮|调暗|虚化|模糊|调色|\b(?:brightness|contrast|saturation|recolor)\b/i;
const lighting =
  /(?:改|换|调整|重新|改变).{0,4}(?:光影|照明|光线|逆光|柔光|硬光|侧光)|(?:光线|光影|照明).{0,4}(?:换|改|调)|relight/i;
function deliveryOnly(part) {
  if (
    /(?:改成|改为|替换|变成|转成|调成|换成|风格|重绘|重画|调整|修改|绘制|生成|涂成|添加|移动|删除|replace|restyle|change)/i.test(
      part,
    )
  )
    return false;
  return /(?:返回|发我|给我|导出|交付|下载|保存|return|provide|deliver|send).{0,40}(?:整张|整幅|全图|整个画面|whole|entire)|(?:整张|整幅|全图|整个画面).{0,28}(?:给我|发我|下载|导出|交付)$/i.test(
    part,
  );
}
function clauses(say) {
  // "Return the entire image" describes delivery, not which pixels may change.
  return say
    .split(/[，。；,;!?！?\n]|\.\s+/u)
    .map((part) => part.trim())
    .filter(
      (part) =>
        part &&
        !/^(?:我决定)?先保留(?:这个)?底稿$/.test(part) &&
        !/^(?:not|don't|do not)\b.{0,16}(?:whole|entire)/i.test(part) &&
        !deliveryOnly(part) &&
        !/^\s*(?:保留|保持|延续|沿用|不要改|不修改|不动|keep\b|preserve\b)/i.test(part) &&
        !/(?:不变|不动|不改|原样保留|继续保留|保持原样|unchanged)\s*$/i.test(part),
    );
}
function actions(say) {
  return clauses(say).join(' ');
}
// "Send yesterday's generated file" is a file request. A new creative
// operation may also ask for a download, so check the actual verbs first.
function retrieval(say) {
  const text = say.replace(/[「“『《"'][^」”』》"']*[」”』》"']/gu, '');
  const asset =
    /原图|原件|原文件|原始文件|原尺寸|高清图|图片|整张图|图像|工程|上一版|那一版|之前的图|刚才的图|文件|original|image/i;
  const send =
    /补发|找回|取回|下载|再发|发(?:我|一下|原图)|给我|重新发送|提供|导出|resend|recover|send|download/i;
  if (!asset.test(text) || !send.test(text)) return false;
  if (
    !/原图|原件|原文件|原始|原尺寸|工程|上[一次]|这[一张次]|那[一张次]|之前|刚才|最新|昨天|补发|找回|取回|再发|下载|导出|original|again|resend|recover|download/i.test(
      text,
    )
  )
    return false;
  const verbs = text
    .replace(
      /(?:不用|不要|别|无需|不必)(?:再|重新)?(?:生成|画|重画|生图)|(?:生成|画|做)(?:过|好|完)?的|(?:do not|don't) (?:generate|draw|edit)/gi,
      '',
    )
    // Past operations identify a version, not an action to repeat.
    .replace(
      /(?:去掉|移除|改动|换风格|重绘|转成|改成|改为|换成|换为|调整|移动|旋转|替换|删除|提亮|调暗)[^，。；、,;]{0,18}?[前后](?=的|那|这|第|原图|原件|[，。、])/g,
      '',
    );
  return !/(?:生成|生图|绘制|创作|重绘|重画|画(?:一|个|张|幅|另|出)|做一|改成|转成|改为|转为|换成|换为|调整|移动|旋转|替换|删除|去掉|移除|还原|重做|撤销|提亮|调暗|换风格|\b(?:generate|create|redraw|draw|replace|restyle|edit)\b)/i.test(
    verbs,
  );
}
function choose(say, revision, { selection = false, box = false, named = false, flat = false } = {}) {
  const mode = phase(say, revision);
  if (mode !== 'revise')
    return { phase: mode, route: { consult: 'consult', explore: 'options', create: 'generate' }[mode] };
  const bounded = boundary.test(say);
  const action = actions(say);
  const all = whole.test(action);
  const relight = lighting.test(action);
  const style =
    named || /换(?:个|成|一种)?风格|转(?:换)?风格|变成.{1,18}风格|风格(?:转|改|换)|\brestyle\b/i.test(say);
  let route;
  if (
    /^(?:(?:只|请|这次)?(?:取消|解除|放开|不再限制|不再要求)|仅记录|只记住|先记下)/.test(action) &&
    !/(?:改成|转成|换成|改为|重新|绘制|重画|改用|换为|画一|补成|填成|添加|删除|提亮|移动|隐藏|旋转)/.test(
      action,
    )
  )
    route = 'record';
  else if (all && bounded) route = 'clarify';
  else if (flat && lettering.test(action) && !all) route = 'local';
  else if (!flat && /(?:隐藏|显示|删除|移除|去掉).{0,8}(?:标题|文字|图层|方块|色块|圆形)/.test(action))
    route = 'deterministic';
  else if (
    precise.test(action) &&
    !/(?:补画|补上|替换为一|(?:换|改)成一[个只头颗条座棵朵]|画一|重新绘制|重绘|添一)/.test(action) &&
    !(style && all)
  )
    route = 'deterministic';
  else if (
    all ||
    (!bounded &&
      !selection &&
      !box &&
      ((style && !local.test(action)) ||
        (relight && !/局部|背景|前景|主体|左边|右边|人物|区域/.test(action))))
  )
    route = 'global';
  else route = 'local';
  return { phase: mode, route };
}
const labels = {
  keep: '保留内容',
  style: '艺术方向',
  color: '色彩',
  composition: '构图',
  light: '光影',
  mood: '情绪',
  size: '尺寸',
  text: '文字',
  visible: '可见性',
};
function prepare(say, o, d, flags = {}) {
  if (retrieval(say))
    return { phase: 'consult', route: 'recover', styles: { queries: [], matches: [], unmatched: [] } };
  const query = styles(say, o);
  const decision = choose(say, !!d, {
    ...flags,
    flat: d?.layers.length === 1 && d.layers[0].type === 'image',
    named: query.queries.length > 0,
  });
  const result = { ...decision, styles: query };
  if (decision.route === 'options') return { ...result, options: { min: 2, max: 3, recommend: true } };
  if (['consult', 'recover'].includes(decision.route)) return result;
  if (decision.route === 'clarify')
    return { ...result, reason: '全图转风格和严格限定局部同时出现，请确认本轮需要改变的范围。' };
  const base = d || { layers: [], history: [], future: [] };
  const state = C.merge(base, o);
  const action = actions(say);
  const obsoleted = new Set();
  // Only suppress a contradicted cue in this draft. Changing saved state
  // remains explicit and scoped via the host's delta, never a keyword guess.
  if (decision.route === 'global') {
    if (
      query.queries.length ||
      /(?:改|换|转).{0,6}(?:风格|画风|照片)|(?:取消|放开|解除).{0,6}风格/.test(action)
    )
      obsoleted.add('style');
    if (lighting.test(action)) obsoleted.add('light');
    for (const key of ['color', 'composition', 'mood']) {
      if (
        new RegExp(
          '(?:修改|调整|改|换|取消|放开|解除).{0,5}' +
            labels[key] +
            '|' +
            labels[key] +
            '.{0,4}(?:换|改|调)',
        ).test(action)
      )
        obsoleted.add(key);
    }
  }
  result.obligations = C.details(state).filter(
    (r) =>
      C.active(r) &&
      (r.scope !== 'board' ||
        !obsoleted.has(r.field) ||
        o[r.field] !== undefined ||
        o.intent?.some((x) => x.field === r.field && x.scope === 'board' && x.source === 'user')),
  );
  if (['deterministic', 'record'].includes(result.route)) return result;
  handoff(say, result);
  if (d) result.inspect = ['主体', '此前的增删', '构图', '文字', '未获准改动的部分'];
  return result;
}
function handoff(say, result, ids) {
  const carried = result.obligations
    .filter((r) => !say.includes(r.value) && (!ids || r.scope !== 'layer' || ids.includes(r.target)))
    .map((r) => (r.target ? '[' + r.target + '] ' : '') + labels[r.field] + ' ' + r.value);
  result.handoff = { status: 'prepared', prompt: [say, ...carried].join('\n') };
}
module.exports = { extract, prepare, choose, boundary, whole, local, tone, actions, clauses, handoff };

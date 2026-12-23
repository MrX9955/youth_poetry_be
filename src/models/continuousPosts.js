const Post = require('./Post');

// Older editors published one record per page. Only combine complete,
// sequential runs from the same author, leaving the stored originals intact.
async function continuousPosts(rows, resolved = new Map(), includeIds = false) {
  const result = [];
  for (const row of rows) {
    const id = String(row._id);
    const match = row.type === 'text' && row.title?.match(/^(.*)\(Page (\d+) of (\d+)\)$/);
    const count = match && Number(match[3]);
    if (row.isPublished !== false && row.author && count >= 2 && count <= 100 && !resolved.has(id)) {
      const titles = Array.from({length: count}, (_, i) => match[1] + '(Page ' + (i+1) + ' of ' + count + ')');
      const time = row.createdAt.getTime();
      const pages = await Post.find({
        author: row.author._id, isPublished: true, type: 'text', title: { $in: titles },
        createdAt: { $gte: new Date(time - 300000), $lte: new Date(time + 300000) },
      }).select('title mergedTitle content createdAt').sort({createdAt: 1, _id: 1}).limit(count + 1).lean();
      if (pages.length === count && pages.every((p,i) => p.title === titles[i]) &&
          pages[count-1].createdAt - pages[0].createdAt <= 300000) {
        for (const page of pages) resolved.set(String(page._id), null);
        resolved.set(String(pages[0]._id), {
          ...(includeIds ? { pageIds: pages.map(p => p._id) } : {}),
          title: pages[0].mergedTitle ?? match[1].trim(),
          content: pages[0].mergedTitle != null ? pages[0].content : pages.map(p => p.content).join('\n\n'),
        });
      }
    }
    if (!resolved.has(id)) result.push(row);
    else if (resolved.get(id)) result.push({ ...row, ...resolved.get(id) });
  }
  return result;
}

module.exports = continuousPosts;

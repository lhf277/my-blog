'use strict';

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(text, maxLen) {
  if (!text || text.length <= maxLen) return text || '';
  return text.slice(0, maxLen).trim() + '...';
}

hexo.extend.generator.register('slim-atom', function (locals) {
  var config = this.config;
  var baseUrl = (config.url || 'https://blog.yukina.ink').replace(/\/+$/, '');
  var posts = locals.posts.sort('-date').filter(function (p) {
    return p.published !== false;
  }).slice(0, 10);

  var latestUpdated = posts.length
    ? (posts.data[0].updated || posts.data[0].date).toISOString()
    : new Date().toISOString();

  var lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    '  <title>' + escapeXml(config.title || 'Yukina') + '</title>',
    '  <subtitle>' + escapeXml(config.subtitle || '') + '</subtitle>',
    '  <link href="' + escapeXml(baseUrl + '/atom.xml') + '" rel="self"/>',
    '  <link href="' + escapeXml(baseUrl + '/') + '"/>',
    '  <updated>' + latestUpdated + '</updated>',
    '  <id>' + escapeXml(baseUrl + '/') + '</id>',
    '  <author><name>' + escapeXml(config.author || 'Yukina') + '</name></author>'
  ];

  posts.forEach(function (post) {
    var postPath = post.path.replace(/^\/+/, '');
    var postUrl = baseUrl + '/' + postPath;
    var pubDate = post.date ? post.date.toISOString() : latestUpdated;
    var updDate = (post.updated || post.date) ? (post.updated || post.date).toISOString() : pubDate;
    var summary = post.description
      ? stripHtml(post.description)
      : truncate(stripHtml(post.excerpt || post.content), 160);

    lines.push('  <entry>');
    lines.push('    <title>' + escapeXml(post.title || '') + '</title>');
    lines.push('    <link href="' + escapeXml(postUrl) + '"/>');
    lines.push('    <id>' + escapeXml(postUrl) + '</id>');
    lines.push('    <published>' + pubDate + '</published>');
    lines.push('    <updated>' + updDate + '</updated>');
    if (summary) {
      lines.push('    <summary type="text">' + escapeXml(summary) + '</summary>');
    }
    if (post.categories && post.categories.length) {
      post.categories.forEach(function (cat) {
        lines.push('    <category term="' + escapeXml(cat.name) + '"/>');
      });
    }
    lines.push('  </entry>');
  });

  lines.push('</feed>');

  return {
    path: 'atom.xml',
    data: lines.join('\n')
  };
});

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) {
      return Response.json({ results: [] });
    }

    const results = [];

    try {
      const ddgRes = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; NeuroLocalBot/1.0)',
        },
      });
      if (ddgRes.ok) {
        const html = await ddgRes.text();
        const titleRegex = /<a[^>]*class="result__a"[^>]*>(.*?)<\/a>/gs;
        const snippetRegex = /<a[^>]*class="result__snippet"[^>]*>(.*?)<\/a>/gs;
        const titles = [...html.matchAll(titleRegex)].map((m) =>
          m[1].replace(/<[^>]+>/g, '').trim()
        );
        const snippets = [...html.matchAll(snippetRegex)].map((m) =>
          m[1].replace(/<[^>]+>/g, '').trim()
        );
        for (let i = 0; i < Math.min(titles.length, snippets.length, 4); i++) {
          if (titles[i] && snippets[i]) {
            results.push({ title: titles[i], snippet: snippets[i] });
          }
        }
      }
    } catch (_) {}

    if (results.length === 0) {
      try {
        const wikiRes = await fetch(
          `https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&utf8=1&srlimit=3`
        );
        if (wikiRes.ok) {
          const data = await wikiRes.json();
          for (const item of data?.query?.search || []) {
            results.push({
              title: item.title,
              snippet: item.snippet.replace(/<[^>]+>/g, '').trim(),
            });
          }
        }
      } catch (_) {}
    }

    return Response.json({ results });
  },
};

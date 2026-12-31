/** Minimal, dependency-free PDF writer for plain-text reports (enough for portfolio-grade export). */
function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[^\x20-\x7E]/g, '?');
}

export function textPdf(title: string, lines: string[]): Buffer {
  const all = [title, '='.repeat(title.length), '', ...lines];
  const pages: string[] = [];
  const pageLines = 52;
  for (let i = 0; i < all.length; i += pageLines) {
    const chunk = all.slice(i, i + pageLines);
    let content = 'BT /F1 11 Tf 48 790 Td 14 TL\n';
    for (const line of chunk) content += `(${esc(line.slice(0, 110))}) Tj T*\n`;
    content += 'ET';
    pages.push(content);
  }
  const objects: string[] = [];
  const add = (s: string) => { objects.push(s); return objects.length; };
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds: number[] = [];
  const contentIds: number[] = [];
  for (const p of pages) {
    const cid = add(`<< /Length ${p.length} >>\nstream\n${p}\nendstream`);
    contentIds.push(cid);
  }
  for (const cid of contentIds) {
    const pid = add(`<< /Type /Page Parent 0 0 R MediaBox [0 0 612 842] Resources << /Font << /F1 ${fontId} 0 R >> >> Contents ${cid} 0 R >>`);
    pageIds.push(pid);
  }
  const pagesId = add(`<< /Type /Pages Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] Count ${pageIds.length} >>`);
  // Fix parent references now that pagesId exists
  for (const pid of pageIds) objects[pid - 1] = objects[pid - 1].replace('Parent 0 0 R', `Parent ${pagesId} 0 R`);
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  void catalogId;
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

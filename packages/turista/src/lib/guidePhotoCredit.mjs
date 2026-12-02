// Legacy credits remain plain text. Extended credits use:
// human-readable credit | original Commons file page | Creative Commons license.
export function guidePhotoCredit(value) {
  const raw=typeof value==='string'?value:'';
  const parts=raw.split(' | ');
  if(parts.length!==3 || !parts[0].trim())return {text:raw};
  try {
    const source=new URL(parts[1]), license=new URL(parts[2]);
    const safe=u=>u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash;
    if(!safe(source)||!safe(license)||source.hostname!=='commons.wikimedia.org'||
      !source.pathname.startsWith('/wiki/File:')||source.pathname.length<=11||
      license.hostname!=='creativecommons.org'||
      !/^\/(?:licenses\/(?:by|by-sa)\/(?:2\.0|2\.5|3\.0|4\.0)|publicdomain\/zero\/1\.0)\/$/.test(license.pathname))
      return {text:raw};
    return {text:parts[0].trim(),source:source.href,license:license.href};
  } catch {return {text:raw};}
}

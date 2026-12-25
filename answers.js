const norm = s => String(s).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function dist(a,b){ // Damerau-Levenshtein
  const d=[...Array(a.length+1)].map((_,i)=>[i,...Array(b.length).fill(0)]);
  for(let j=0;j<=b.length;j++)d[0][j]=j;
  for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++){
    d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]!==b[j-1]));
    if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d[i][j]=Math.min(d[i][j],d[i-2][j-2]+1);
  }
  return d[a.length][b.length];
}
function check(guess,answer,isArtist){
  const options=[answer,answer.replace(/[([].*?[)\]]| - .*$/g,'')];
  if(isArtist)options.push(...answer.split(/,|&| feat\.? | ft\.? /i));
  const g=norm(guess); let result='no';
  for(const a of options.map(norm).filter(Boolean)){
    const d=dist(g,a), ok=a.length<=3?0:a.length<=10?1:2;
    if(d<=ok)return 'yes';
    if(d<=ok+2&&d/a.length<=0.4)result='near';
  }
  return result;
}
module.exports={check};

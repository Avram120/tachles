/* Interactive add-ons after the feedback, one screen per door. Nothing here is sent anywhere. */
(function(){
var st=document.createElement("style");st.textContent=".pl-box{margin-top:18px;padding:14px;border-radius:14px;border:1px solid var(--g4);background:rgba(201,151,74,.06)}\n.pl-ask{font-weight:700;color:var(--g1);margin:0 0 10px;font-size:16px}\n.pl-verdict{font-weight:700;margin:8px 0}\n.pl-verdict.ok{color:var(--ok)} .pl-verdict.so{color:var(--g1)}\n.pl-lab{font-size:14px;color:var(--text2);margin:10px 0 6px}\n.pl-chips{display:flex;flex-wrap:wrap;gap:6px}\n.pl-chip{font:inherit;font-size:14px;padding:7px 12px;border-radius:20px;border:1px solid var(--line);background:var(--smoke);color:var(--text);cursor:pointer}\n.pl-chip.on{background:var(--gold);color:#1a1712;border-color:transparent;font-weight:700}\n.pl-box input[type=text],.pl-box input[type=number]{width:100%;font:inherit;font-size:16px;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:#121211;color:var(--text)}\n.pl-out{margin-top:14px;padding:14px;border-radius:14px;border:1px solid var(--g3);background:rgba(201,151,74,.10)}\n.pl-out h4{margin:0 0 6px;color:var(--g1);font-size:15px}\n.pl-out p{margin:0;font-size:17px;font-weight:500}\n.pl-out .big{font-size:26px;font-weight:900;color:var(--g1)}\n.pl-btn{display:inline-block;margin-top:10px;font:inherit;font-size:14px;font-weight:700;padding:8px 14px;border-radius:10px;border:none;background:var(--gold);color:#1a1712;cursor:pointer}\n.pl-chat{display:flex;flex-direction:column;gap:8px;margin-bottom:10px}\n.pl-b{max-width:86%;padding:9px 13px;border-radius:14px;font-size:16px}\n.pl-b.them{align-self:flex-end;background:#2f2e2a;border-bottom-left-radius:4px}\n.pl-b.me{align-self:flex-start;background:#3a3221;border:1px solid var(--g4);border-bottom-right-radius:4px}\n.pl-who{font-size:12px;color:var(--muted);margin-bottom:2px}\n.pl-again{background:none;border:none;color:var(--text2);font:inherit;font-size:14px;text-decoration:underline;cursor:pointer;margin-top:10px}\n.pl-priv{font-size:12px;color:var(--muted);margin-top:8px}\n.pl-opt{display:block;width:100%;text-align:right;font:inherit;font-size:16px;padding:12px 14px;margin:0 0 8px;border-radius:12px;border:1px solid var(--line);background:rgba(42,41,38,.7);color:var(--text);cursor:pointer}\n.pl-opt.right{border-color:var(--ok);background:rgba(159,197,143,.12)}\n.pl-opt.dim{opacity:.45}\n.pl-opt:disabled{cursor:default}\n.pl-r{font-size:16px;margin:0 0 8px;line-height:1.7}\n.pl-box{margin-top:16px}\n";document.head.appendChild(st);
function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
var idea = function(){ return window.__isIdea && window.__isIdea(); };
var keep = function(k, t, x){ if (window.__saveBuilt) window.__saveBuilt(k, { t:t, x:x }); };
/* 1. marketing: build your "what we do" sentence */
function pitch(box){
  box.innerHTML = '<p class="pl-ask">' + (idea() ? 'בואו ננסח את זה כבר עכשיו. השלימו שלוש שורות קצרות, ותקבלו משפט מוכן לפעם הבאה שישאלו אתכם על מה אתם עובדים:' : 'בואו ננסח את זה כבר עכשיו. השלימו שלוש שורות קצרות, ותקבלו משפט מוכן לפעם הבאה שישאלו אתכם מה אתם עושים:') + '</p>' +
   '<div class="pl-lab">למי זה מתאים? (למשל: לבעלי חנויות, להורים לילדים קטנים)</div><input type="text" id="p1">' +
   '<div class="pl-lab">מה מציק להם לפני שהם מגיעים אליכם? (למשל: שאין להם זמן לסדר את החשבונות)</div><input type="text" id="p2">' +
   '<div class="pl-lab">מה משתנה אצלם אחרי שעובדים איתכם? (למשל: שהם יודעים כל חודש כמה נשאר להם)</div><input type="text" id="p3">' +
   '<button class="pl-btn" id="go">לבנות את המשפט</button><div id="out"></div>' +
   '<div class="pl-priv">מה שכותבים כאן נשאר רק בטלפון שלכם, ולא נשלח לשום מקום.</div>';
  box.querySelector('#go').onclick = function(){
    var a = box.querySelector('#p1').value.trim() || 'לבעלי חנויות', b = box.querySelector('#p2').value.trim() || 'שאין להם זמן לסדר את החשבונות', c = box.querySelector('#p3').value.trim() || 'שהם יודעים כל חודש כמה נשאר להם';
    var s = 'אנחנו עוזרים ' + a + ' ' + b + '. אחרי שעובדים איתנו, ' + c.replace(/^ש/, '') + '.';
    keep('marketing/2', 'המשפט שלכם כששואלים מה אתם עושים', '"' + s + '"');
    box.querySelector('#out').innerHTML = '<div class="pl-out fade"><h4>המשפט שלכם:</h4><p>"' + esc(s) + '"</p></div><p class="pl-r" style="margin-top:10px">עכשיו תגידו אותו בקול. אם הוא יוצא לכם בנשימה אחת, ומי שמולכם יכול לחזור עליו, הוא מוכן.</p>';
  };
}

/* 2. sales: "I need to think about it" conversation */
function roleplay(box){
  var first = idea() ? 'זה נשמע מעניין. אני צריך לחשוב על זה.' : 'אוקיי, הבנתי. אני צריך לחשוב על זה.';
  var R = [
    { me:'"בטח, תחשוב בנחת, ותחזור אליי."', them:'"תודה, אני אחזור אליך."', v:'הוא יצא מהשיחה בלי תאריך ובלי סיבה לחזור, ולכן ההחלטה עליכם עלולה להידחות שוב ושוב. שאלה אחת לפני הסיום הייתה משאירה את השיחה פתוחה.', ok:false },
    { me:'"בשמחה. רק כדי שאוכל לעזור, מה עוד לא סגור אצלך?"', them:'"האמת? אני לא בטוח שזה מתאים לגודל של העסק שלי."', v:'מצוין. במקום לחכות, שאלתם, ועכשיו אתם יודעים בדיוק מה עוצר אותו, ויכולים לענות על זה כבר בשיחה הזו.', ok:true },
    { me:'"אם תסגור היום, אני נותן לך עשרה אחוז הנחה."', them:'"יפה. ואם אחכה לשבוע הבא, אולי תיתן עשרים?"', v:'ההנחה הגיעה לפני שידעתם מה עוצר אותו, והיא לימדה אותו שהמחיר שלכם זז. ייתכן שבכלל לא הכסף היה הבעיה.', ok:false },
    { me:'"בסדר גמור. מתי נוח לך שנדבר שוב, ביום שלישי?"', them:'"שלישי בערב מתאים לי."', v:'יש תאריך, ולכן השיחה לא נעלמת. אבל עדיין לא ידוע מה עוצר אותו, וכדאי לשאול את זה לפני שנפרדים, כדי להגיע לשיחה הבאה מוכנים.', ok:false }
  ];
  box.innerHTML = '<p class="pl-ask">בואו ננסה את זה בשיחה. ' + (idea() ? 'דמיינו שזה הלקוח הראשון שלכם:' : 'אמרתם ללקוח את המחיר, והוא עונה:') + '</p>' +
    '<div class="pl-chat" id="chat"><div class="pl-b them"><div class="pl-who">הלקוח</div>"' + first + '"</div></div>' +
    '<div id="ro"><p class="pl-ask" style="margin-top:6px">מה אתם עונים?</p>' + R.map(function(x, k){ return '<button class="pl-opt" data-k="' + k + '">' + x.me + '</button>'; }).join('') + '</div>';
  box.querySelectorAll('#ro .pl-opt').forEach(function(b){ b.onclick = function(){
    var x = R[+b.dataset.k], chat = box.querySelector('#chat'); box.querySelector('#ro').remove();
    keep('sales/3', 'כשלקוח אומר "אני צריך לחשוב על זה"', 'לשאול אותו: "רק כדי שאוכל לעזור, מה עוד לא סגור אצלך?"');
    chat.insertAdjacentHTML('beforeend', '<div class="pl-b me fade"><div class="pl-who">אתם</div>' + x.me + '</div>');
    setTimeout(function(){
      chat.insertAdjacentHTML('beforeend', '<div class="pl-b them fade"><div class="pl-who">הלקוח</div>' + x.them + '</div>');
      setTimeout(function(){
        var d = document.createElement('div'); d.className = 'fade';
        d.innerHTML = '<p class="pl-verdict ' + (x.ok ? 'ok' : 'so') + '">' + x.v + '</p><button class="pl-again">לנסות תשובה אחרת</button>';
        box.appendChild(d); d.querySelector('.pl-again').onclick = function(){ roleplay(box); };
      }, 700);
    }, 700);
  }; });
}

/* 3. what you sell: guess */
function guess(box){
  var Q = idea() ? {
    ask:'ניחוש קטן: יש שלושה רעיונות, ועשר שעות בשבוע לעבוד עליהם. מה הכי סביר שיקרה אחרי חודשיים?',
    o:['כל השלושה יתקדמו קצת','אחד מהם יתפוס, ונמשיך איתו','אף אחד מהם עוד לא יגיע ללקוח'], right:2,
    yes:'נכון.', no:'זה יכול לקרות, אבל לרוב זה נגמר אחרת:',
    why:'כשעשר שעות מתחלקות לשלושה, כל רעיון מקבל בערך שלוש שעות בשבוע, וזה מעט מדי כדי להגיע ללקוח. לכן רעיון אחד שמקבל את כל השעות מגיע רחוק יותר משלושה שמתחלקים בהן.'
  } : {
    ask:'ניחוש קטן: לקוח חדש מקבל מכם רשימה של עשרה שירותים. מה הכי סביר שיקרה?',
    o:['יבחר את הכי מתאים לו','ישאל הרבה שאלות, ויקנה יותר','יגיד "אחשוב על זה", וילך'], right:2,
    yes:'נכון.', no:'זה יכול לקרות, אבל הרבה פעמים זה נגמר אחרת:',
    why:'כשיש הרבה אפשרויות, קשה לבחור, וכשקשה לבחור, הכי קל לדחות את ההחלטה. לכן מוצר אחד או שניים ברורים בחזית עוזרים ללקוח להגיד "כן", ואת השאר אפשר להציע למי ששואל.'
  };
  box.innerHTML = '<p class="pl-ask">' + Q.ask + '</p>' + Q.o.map(function(t, k){ return '<button class="pl-opt" data-k="' + k + '">' + t + '</button>'; }).join('');
  box.querySelectorAll('.pl-opt').forEach(function(b){ b.onclick = function(){
    var k = +b.dataset.k;
    box.querySelectorAll('.pl-opt').forEach(function(z){ z.disabled = true; z.classList.add(+z.dataset.k === Q.right ? 'right' : 'dim'); });
    var d = document.createElement('div'); d.className = 'fade';
    d.innerHTML = '<p class="pl-verdict ' + (k === Q.right ? 'ok' : 'so') + '">' + (k === Q.right ? Q.yes : Q.no) + '</p><p class="pl-r">' + Q.why + '</p>';
    box.appendChild(d);
  }; });
}

/* 4. money: calculator */
function calc(box){
  var nis = function(n){ return Math.round(n).toLocaleString('he-IL') + ' ₪'; };
  if (idea()) {
    box.innerHTML = '<p class="pl-ask">בואו נעשה את החשבון כבר עכשיו. גם הערכה מספיקה:</p>' +
      '<div class="pl-lab">כמה כסף יש לכם בצד להתחלה?</div><input type="number" id="c1" inputmode="numeric" placeholder="למשל 40000">' +
      '<div class="pl-lab">כמה תוציאו על העסק עד הלקוח הראשון?</div><input type="number" id="c2" inputmode="numeric" placeholder="למשל 10000">' +
      '<div class="pl-lab">כמה הבית והעסק צריכים בכל חודש?</div><input type="number" id="c3" inputmode="numeric" placeholder="למשל 12000">' +
      '<div id="out"></div><div class="pl-priv">המספרים נשארים רק בטלפון שלכם, ולא נשלחים לשום מקום.</div>';
    var up = function(){
      var a = +box.querySelector('#c1').value, b = +box.querySelector('#c2').value, c = +box.querySelector('#c3').value;
      if (!a || !c) { box.querySelector('#out').innerHTML = ''; return; }
      var m = Math.max(0, (a - b) / c);
      keep('money/1', 'לכמה זמן יספיק הכסף של ההתחלה', m < 1 ? 'פחות מחודש' : 'בערך ' + m.toFixed(1).replace('.0','') + ' חודשים');
      box.querySelector('#out').innerHTML = '<div class="pl-out"><h4>אחרי ההוצאות של ההתחלה, הכסף יספיק לכם בערך ל:</h4><p class="big">' + (m < 1 ? 'פחות מחודש' : m.toFixed(1).replace('.0','') + ' חודשים') + '</p><p style="margin-top:6px;font-size:15px">זה הזמן שיש לעסק להתחיל להכניס. כדאי לכתוב את התאריך הזה ביומן, ולקבוע מה צריך לקרות עד אליו.</p></div>';
    };
  } else {
    box.innerHTML = '<p class="pl-ask">בואו נעשה את החשבון כבר עכשיו, על החודש שעבר. גם הערכה מספיקה:</p>' +
      '<div class="pl-lab">כמה נכנס לעסק בחודש שעבר?</div><input type="number" id="c1" inputmode="numeric" placeholder="למשל 30000">' +
      '<div class="pl-lab">כמה יצא על העסק? (שכירות, חומרים, דלק, פרסום, הוראות קבע)</div><input type="number" id="c2" inputmode="numeric" placeholder="למשל 14000">' +
      '<div class="pl-lab">ומה הייתם צריכים לקחת הביתה כמשכורת?</div><input type="number" id="c3" inputmode="numeric" placeholder="למשל 12000">' +
      '<div id="out"></div><div class="pl-priv">המספרים נשארים רק בטלפון שלכם, ולא נשלחים לשום מקום.</div>';
    var up = function(){
      var a = +box.querySelector('#c1').value, b = +box.querySelector('#c2').value, c = +box.querySelector('#c3').value;
      if (!a) { box.querySelector('#out').innerHTML = ''; return; }
      var p = a - b - c;
      keep('money/1', 'מה נשאר לעסק בחודש שעבר, אחרי ההוצאות והמשכורת שלכם', nis(p));
      box.querySelector('#out').innerHTML = '<div class="pl-out"><h4>אחרי ההוצאות והמשכורת שלכם, נשאר לעסק:</h4><p class="big">' + nis(p) + '</p><p style="margin-top:6px;font-size:15px">' +
        (p > 0 ? 'זה הרווח האמיתי של העסק בחודש שעבר. כדאי לעשות את החשבון הזה פעם בחודש, כדי שתדעו אם המספר גדל.' : 'המספר הזה אומר שהעסק לא כיסה החודש את המשכורת שלכם. לא חייב להיות שזה המצב בכל חודש, אבל כדאי לבדוק את זה גם בחודש הבא.') + '</p></div>';
    };
  }
  box.querySelectorAll('input').forEach(function(i){ i.oninput = up; });
}

/* 5. team: the first procedure */
function procedure(box){
  var tasks = ['מענה לפניות של לקוחות','הכנת הצעת מחיר','הזמנה מספקים','תיאום עבודות ביומן','גבייה ותזכורות תשלום'];
  box.innerHTML = '<p class="pl-ask">' + (idea() ? 'בואו נכתוב את הדף הראשון כבר עכשיו. בחרו משימה אחת שתרצו שמישהו אחר יעשה, כשהעסק יתחיל לעבוד:' : 'בואו נכתוב את הדף הראשון כבר עכשיו. בחרו משימה אחת שאתם מסבירים שוב ושוב, או שהייתם רוצים להעביר למישהו אחר:') + '</p>' +
    '<div class="pl-chips">' + tasks.map(function(t){ return '<button class="pl-chip">' + t + '</button>'; }).join('') + '</div>' +
    '<div class="pl-lab">מה עושים, בכמה מילים? (למשל: עונים תוך שעה, ושולחים מחירון)</div><input type="text" id="s1">' +
    '<div class="pl-lab">איך יודעים שזה נעשה טוב? (למשל: הלקוח קיבל תשובה באותו יום)</div><input type="text" id="s2">' +
    '<div class="pl-lab">מתי פונים אליכם? (למשל: רק אם הלקוח מבקש הנחה)</div><input type="text" id="s3">' +
    '<button class="pl-btn" id="go">לבנות את הדף</button><div id="out"></div><div class="pl-priv">מה שכותבים כאן נשאר רק בטלפון שלכם, ולא נשלח לשום מקום.</div>';
  var task = '';
  box.querySelectorAll('.pl-chip').forEach(function(c){ c.onclick = function(){ box.querySelectorAll('.pl-chip').forEach(function(z){ z.classList.remove('on'); }); c.classList.add('on'); task = c.textContent; }; });
  box.querySelector('#go').onclick = function(){
    var a = box.querySelector('#s1').value.trim() || 'עונים תוך שעה, ושולחים מחירון', b = box.querySelector('#s2').value.trim() || 'הלקוח קיבל תשובה באותו יום', c = box.querySelector('#s3').value.trim() || 'רק אם הלקוח מבקש הנחה';
    keep('team/1', 'נוהל: ' + (task || tasks[0]), 'מה עושים: ' + a + '. מתי זה נעשה טוב: ' + b + '. מתי פונים אליכם: ' + c + '.');
    box.querySelector('#out').innerHTML = '<div class="pl-out fade"><h4>נוהל: ' + esc(task || tasks[0]) + '</h4><p><b>מה עושים:</b> ' + esc(a) + '<br><b>מתי זה נעשה טוב:</b> ' + esc(b) + '<br><b>מתי פונים אלינו:</b> ' + esc(c) + '</p></div><p class="pl-r" style="margin-top:10px">זה כל הנוהל. שלוש שורות שמישהו אחר יכול לקרוא ולעשות, בלי לשאול אתכם. בפעם הבאה שתסבירו משהו פעמיים, תכתבו לו גם דף כזה.</p>';
  };
}

/* 6. owner: the goal */
function goal(box){
  var kinds = idea() ? ['לקוחות ראשונים','הכנסה בחודש','מוצר מוכן למכירה'] : ['לקוחות חדשים בחודש','הכנסה בחודש','רווח בחודש','מוצר חדש מוכן'];
  var ex = idea() ? 'לדבר עם חמישה אנשים שיכולים להיות לקוחות' : 'להתקשר לחמישה לקוחות קודמים';
  var months = ['עוד חודש','עוד שלושה חודשים','עוד חצי שנה','עוד שנה'];
  box.innerHTML = '<p class="pl-ask">בואו נגדיר יעד אחד כבר עכשיו. שלוש בחירות קצרות:</p>' +
    '<div class="pl-lab">מה מודדים?</div><div class="pl-chips" data-g="0">' + kinds.map(function(t){ return '<button class="pl-chip">' + t + '</button>'; }).join('') + '</div>' +
    '<div class="pl-lab">כמה? (מספר)</div><input type="number" id="g1" inputmode="numeric" placeholder="למשל 10">' +
    '<div class="pl-lab">עד מתי?</div><div class="pl-chips" data-g="1">' + months.map(function(t){ return '<button class="pl-chip">' + t + '</button>'; }).join('') + '</div>' +
    '<div class="pl-lab">מה הדבר הראשון שתעשו השבוע כדי להתקרב אליו?</div><input type="text" id="g2" placeholder="למשל: ' + ex + '">' +
    '<button class="pl-btn" id="go">לבנות את היעד</button><div id="out"></div><div class="pl-priv">מה שכותבים כאן נשאר רק בטלפון שלכם, ולא נשלח לשום מקום.</div>';
  var pick = ['', ''];
  box.querySelectorAll('.pl-chips').forEach(function(ch){ ch.querySelectorAll('.pl-chip').forEach(function(c){ c.onclick = function(){ ch.querySelectorAll('.pl-chip').forEach(function(z){ z.classList.remove('on'); }); c.classList.add('on'); pick[+ch.dataset.g] = c.textContent; }; }); });
  box.querySelector('#go').onclick = function(){
    var k = pick[0] || kinds[0], n = box.querySelector('#g1').value || '10', m = pick[1] || months[1], a = box.querySelector('#g2').value.trim() || ex;
    keep('owner/3', 'היעד שלכם', m.replace('עוד ', 'בעוד ') + ': ' + n + ' ' + k + '. הצעד של השבוע: ' + a + '.');
    box.querySelector('#out').innerHTML = '<div class="pl-out fade"><h4>היעד שלכם:</h4><p>' + esc(m.replace('עוד ', 'בעוד ')) + ': ' + esc(n) + ' ' + esc(k) + '.<br><b>הצעד של השבוע:</b> ' + esc(a) + '.</p></div><p class="pl-r" style="margin-top:10px">עכשיו יש לפי מה למדוד. כדאי לרשום את היעד במקום שתראו כל שבוע, ולבדוק פעם בחודש אם אתם מתקרבים אליו.</p>';
  };
}


window.PLAYS = { "marketing/2": pitch, "sales/3": roleplay, "dev/1": guess, "money/1": calc, "team/1": procedure, "owner/3": goal };
})();

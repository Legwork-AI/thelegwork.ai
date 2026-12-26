/* Meta Pixel (dataset "Legwork-Website"). External file rather than the stock
   inline snippet because the CSP has no inline scripts; connect.facebook.net
   and www.facebook.com are allowlisted in each page's CSP meta tag.
   Counts page views; js/book-demo.js sends "Lead" when a demo is booked.
   Not loaded for visitors who send a Global Privacy Control signal. */
(function (f, b, e, v, n, t, s) {
  if (navigator.globalPrivacyControl) return;
  if (f.fbq) return;
  n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
  if (!f._fbq) f._fbq = n;
  n.push = n; n.loaded = true; n.version = "2.0"; n.queue = [];
  t = b.createElement(e); t.async = true; t.src = v;
  s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s);
  n("init", "1546069824246858");
  n("track", "PageView");
})(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");

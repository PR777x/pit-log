// Pretends it's a May evening (before the sample data is made), when Home has no top 5 stack.
(() => { const R = Date, o = new R(new R().getFullYear() + '-05-12T20:00:00').getTime() - R.now(); class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + o); } static now() { return R.now() + o; } } window.Date = D; })();

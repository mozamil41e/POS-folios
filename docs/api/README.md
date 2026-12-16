# مسارات API v1

> مولَّد من `server/src/openapi` بالأمر `npm run api:docs` — لا تعدّله يدوياً. المواصفة الكاملة: [openapi.json](openapi.json).

- النجاح: `{ data }`، والقوائم: `{ data, meta: { page, pageSize, total } }`، والأخطاء: `{ error: { code, message, details } }`.
- الصفحات: `?page=1&pageSize=50` (حتى 200).
- الدخول: ترويسة `Authorization: Bearer <token>` من `/api/v1/auth/login`، أو cookie الجلسة التي يضبطها الدخول (`__Host-mizan_session` في الإنتاج). الجلسة تنتهي بعد 12 ساعة دون استعمال، وبعد 7 أيام من الدخول على الأكثر.
- مع cookie الجلسة: كل طلب حفظ يحمل ترويسة `X-CSRF-Token` بقيمة cookie `__Host-mizan_csrf`. وأي طلب حفظ من موقع آخر يُرفض (403 `CSRF_FAILED`).
- البيع يتطلب ترويسة `Idempotency-Key`.

## Health

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `GET` | `/api/v1/health` | عام | هل الخادم وقاعدة البيانات متاحان |

## Auth

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `GET` | `/api/v1/auth/status` | عام | هل الإعداد الأول ما زال مفتوحاً |
| `POST` | `/api/v1/auth/setup` | عام | الإعداد الأول: إنشاء أول مدير (ويضبط cookie الجلسة) |
| `POST` | `/api/v1/auth/login` | عام | تسجيل الدخول (ويضبط cookie الجلسة) |
| `GET` | `/api/v1/auth/me` | أي مستخدم مسجّل | المستخدم الحالي وصلاحياته |
| `POST` | `/api/v1/auth/logout` | أي مستخدم مسجّل | تسجيل الخروج (ويمسح cookie الجلسة) |

## Settings

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `GET` | `/api/v1/settings` | أي مستخدم مسجّل | إعدادات المطعم والطباعة |
| `PUT` | `/api/v1/settings/logo` | `settings.manage` | رفع شعار المطعم |
| `PATCH` | `/api/v1/settings` | `settings.manage` | تعديل الإعدادات |
| `DELETE` | `/api/v1/settings/logo` | `settings.manage` | حذف شعار المطعم |

## Backups

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `POST` | `/api/v1/backups` | `settings.manage` | تنزيل نسخة احتياطية كاملة من قاعدة البيانات |
| `GET` | `/api/v1/backups/status` | `settings.manage` | آخر نسخة احتياطية نُزّلت |

## Roles

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `GET` | `/api/v1/roles` | `users.manage` | كل الأدوار |
| `POST` | `/api/v1/roles` | `users.manage` | إنشاء دور |
| `PATCH` | `/api/v1/roles/:id` | `users.manage` | تعديل دور |
| `DELETE` | `/api/v1/roles/:id` | `users.manage` | حذف دور بلا مستخدمين |

## Audit

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `GET` | `/api/v1/audit-logs` | `audit.view` | سجل التدقيق، الأحدث أولاً؛ فلترة بالتاريخ والمستخدم ونوع العملية والمستند |

## Reports

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `GET` | `/api/v1/reports/sales-summary` | `reports.view` | ملخص المبيعات لفترة من كل المستندات: المبيعات والمرتجعات وطرق الدفع والربح والمشتريات والسندات والضريبة المستحقة والأكثر مبيعاً والأيام والمبيعات حسب الساعة |
| `GET` | `/api/v1/reports/daily-sales` | `reports.view` | المبيعات اليومية بعد المرتجعات (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/payment-methods` | `reports.view` | المبيعات حسب طرق الدفع (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/top-items` | `reports.view` | الأصناف الأكثر مبيعاً (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/credit-notes` | `reports.view` | فواتير المرتجعات (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/returned-items` | `reports.view` | الأصناف المرتجعة (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/customers` | `reports.view` | مبيعات وكشوفات العملاء (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/customer-profit` | `reports.view` | أرباح العملاء (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/gross-profit` | `reports.view` | مجمل الربح لكل فاتورة (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/slow-movers` | `reports.view` | الأصناف الراكدة (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/purchases` | `reports.view` | فواتير المشتريات وضريبة المدخلات (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/purchases-by-supplier` | `reports.view` | المشتريات حسب المورد (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/supplier-payables` | `reports.view` | ذمم ومستحقات الموردين (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/vouchers` | `reports.view` | سندات القبض والصرف (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/operating-expenses` | `reports.view` | المصروفات التشغيلية (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/revenues-expenses` | `reports.view` | الإيرادات والمصروفات (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/stock-movements` | `reports.view` | عمليات الأصناف خلال فترة (محسوب في الخادم من كل حركات الفترة) |
| `GET` | `/api/v1/reports/wastage` | `reports.view` | إهلاك المنتجات (محسوب في الخادم من كل حركات الفترة) |
| `GET` | `/api/v1/reports/prepared-products` | `reports.view` | المنتجات المحضّرة: الرصيد أول الفترة وآخرها والمنتج والمبيع والتالف والمستخدم (محسوب في الخادم من كل حركات الفترة) |
| `GET` | `/api/v1/reports/raw-consumption` | `reports.view` | استهلاك المواد الخام في الإنتاج (محسوب في الخادم من كل حركات الفترة) |
| `GET` | `/api/v1/reports/daily-production` | `reports.view` | الإنتاج اليومي لكل منتج (محسوب في الخادم من كل دفعات الفترة) |
| `GET` | `/api/v1/reports/production-cost` | `reports.view` | تكلفة الإنتاج لكل دفعة مقارنة بتقدير الوصفة اليوم (محسوب في الخادم من كل دفعات الفترة) |
| `GET` | `/api/v1/reports/purchase-items` | `reports.view` | أصناف المشتريات بوحدة المورد وما دخل المخزون بالوحدة الأساسية (محسوب في الخادم من كل مشتريات الفترة) |
| `GET` | `/api/v1/reports/trial-balance` | `reports.view` | ميزان المراجعة (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/financial-position` | `reports.view` | الموقف المالي (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/net-profit` | `reports.view` | صافي الربح (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/cash-drawer` | `reports.view` | عمليات الدرج (محسوب في الخادم من كل مستندات الفترة) |
| `GET` | `/api/v1/reports/balance-sheet` | `reports.view` | الميزانية (محسوب في الخادم من كل مستندات الفترة) |

## Users

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `GET` | `/api/v1/users` | `users.manage` | كل حسابات المستخدمين |
| `POST` | `/api/v1/users` | `users.manage` | إنشاء حساب مستخدم |
| `PATCH` | `/api/v1/users/:id` | `users.manage` | تعديل حساب مستخدم |
| `DELETE` | `/api/v1/users/:id` | `users.manage` | حذف حساب مستخدم لا سجلات له (وإلا يُعطَّل) |

## Customers

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `POST` | `/api/v1/customers` | `customers.manage` | إضافة عميل |
| `GET` | `/api/v1/customers` | قراءة `customers` | العملاء، الأقدم أولاً |
| `GET` | `/api/v1/customers/:id` | قراءة `customers` | عميل واحد |
| `PATCH` | `/api/v1/customers/:id` | `customers.manage` | تعديل عميل |

## Suppliers

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `POST` | `/api/v1/suppliers` | `purchases.manage` | إضافة مورد |
| `GET` | `/api/v1/suppliers` | قراءة `suppliers` | الموردون، الأحدث أولاً |
| `GET` | `/api/v1/suppliers/:id` | قراءة `suppliers` | مورد واحد |
| `PATCH` | `/api/v1/suppliers/:id` | `purchases.manage` | تعديل مورد |

## Units

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `POST` | `/api/v1/units` | `inventory.manage` | إضافة وحدة قياس |
| `GET` | `/api/v1/units` | قراءة `units` | وحدات القياس |
| `PATCH` | `/api/v1/units/:id` | `inventory.manage` | إعادة تسمية وحدة قياس |

## Categories

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `POST` | `/api/v1/categories` | `inventory.manage` | إضافة تصنيف |
| `GET` | `/api/v1/categories` | قراءة `categories` | كل التصنيفات بترتيب نقطة البيع |
| `PATCH` | `/api/v1/categories/:id` | `inventory.manage` | إعادة تسمية تصنيف |
| `PUT` | `/api/v1/categories/order` | `inventory.manage` | ترتيب التصنيفات |
| `DELETE` | `/api/v1/categories/:id` | `inventory.manage` | حذف تصنيف بلا أصناف نشطة |

## Products

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `POST` | `/api/v1/products` | `inventory.manage` | إضافة صنف (الرصيد الافتتاحي حركة مخزون) |
| `GET` | `/api/v1/products` | قراءة `products` | الأصناف النشطة، الأقدم أولاً؛ active=0 للمعطّلة |
| `GET` | `/api/v1/products/:id` | قراءة `products` | صنف نشط واحد |
| `PATCH` | `/api/v1/products/:id` | `inventory.manage` | تعديل صنف (لا يغيّر الرصيد) |
| `PUT` | `/api/v1/products/:id/image` | `inventory.manage` | رفع صورة الصنف |
| `GET` | `/api/v1/products/:id/image` | قراءة `products` | صورة الصنف |
| `DELETE` | `/api/v1/products/:id/image` | `inventory.manage` | حذف صورة الصنف |
| `PUT` | `/api/v1/products/order` | `inventory.manage` | ترتيب الأصناف في شاشة البيع |
| `POST` | `/api/v1/products/import` | `inventory.manage` | استيراد الأصناف من CSV (معاينة افتراضياً) |
| `POST` | `/api/v1/products/:id/deactivate` | `inventory.manage` | تعطيل صنف: يختفي من البيع والنماذج وتقارير المخزون وتبقى مستنداته |
| `DELETE` | `/api/v1/products/:id` | `inventory.manage` | حذف صنف نهائياً إن لم تكن عليه أي حركة، وإلا يُعطَّل |
| `POST` | `/api/v1/products/:id/activate` | `inventory.manage` | تفعيل صنف معطّل |

## Stock

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `POST` | `/api/v1/stock-movements` | `inventory.adjust` | تسجيل حركة مخزون |
| `POST` | `/api/v1/stock-movements/waste` | `inventory.adjust` | تسجيل تالف بسببه وتكلفته، برقم WST- |
| `GET` | `/api/v1/stock-movements` | قراءة `movements` | حركات المخزون، الأحدث أولاً |

## Purchases

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `POST` | `/api/v1/purchases` | `purchases.manage` | تسجيل فاتورة شراء (تضيف للمخزون) |
| `GET` | `/api/v1/purchases` | قراءة `purchases` | المشتريات وبنودها، الأحدث أولاً؛ بحث بالرقم أو المورد أو رقم فاتورة المورد وفلترة بالتاريخ وحالة السداد أو الإلغاء |
| `GET` | `/api/v1/purchases/summary` | قراءة `purchases` | أرقام شاشة المشتريات: مجموع ما تبقيه فلاتر القائمة من كل الفواتير (العدد والإجمالي والضريبة والمستحق)، والملغاة لا تُحسب |
| `GET` | `/api/v1/purchases/by-supplier` | قراءة `purchases` | لكل مورد: عدد فواتيره السارية وإجماليها والمستحق عليها |
| `GET` | `/api/v1/purchases/:id` | قراءة `purchases` | فاتورة شراء واحدة |
| `POST` | `/api/v1/purchases/:id/payments` | `purchases.manage` | دفعة لمورد |
| `POST` | `/api/v1/purchases/:id/void` | `purchases.manage` | إلغاء فاتورة شراء كاملة مع السبب (تخرج كمياتها من المخزون ولا تدخل في أي تقرير) |

## Production

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `PUT` | `/api/v1/products/:id/recipe` | `production.manage` | كتابة وصفة صنف محضّر |
| `GET` | `/api/v1/recipes` | `production.manage` | وصفات الأصناف المحضّرة |
| `POST` | `/api/v1/production-batches` | `production.manage` | دفعة إنتاج: تُخصم مواد الوصفة ويُضاف الناتج بتكلفتها، وتُرفض كاملة عند نقص أي مادة |
| `GET` | `/api/v1/production-batches` | `production.manage` | دفعات الإنتاج، الأحدث أولاً |
| `GET` | `/api/v1/production-batches/:id` | `production.manage` | دفعة إنتاج واحدة |
| `POST` | `/api/v1/production-batches/:id/void` | `production.manage` | إلغاء دفعة إنتاج كاملة مع السبب (يُسحب الناتج وتعود المواد) |

## Shifts

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `GET` | `/api/v1/shifts/current` | `shifts.operate` | الوردية المفتوحة أو لا شيء، والمتوقع لمن يملك مراجعة الورديات فقط (العدّ الأعمى) |
| `POST` | `/api/v1/shifts` | `shifts.operate` | فتح وردية الدرج بالفكّة، وردية واحدة في كل وقت |
| `GET` | `/api/v1/shifts` | `shifts.manage` | الورديات، الأحدث أولاً، بالمتوقع والمعدود والفروقات؛ فلترة بيوم الفتح |
| `GET` | `/api/v1/shifts/:id` | `shifts.manage` | وردية واحدة بأرقامها وحركات السحب والإيداع |
| `POST` | `/api/v1/shifts/:id/cash-movements` | `shifts.manage` | سحب من الدرج أو إيداع فيه أثناء الوردية المفتوحة، وليس سند صرف |
| `PATCH` | `/api/v1/shifts/:id` | `shifts.manage` | ملاحظة المدير على الوردية، والأرقام لا تتغير |
| `POST` | `/api/v1/shifts/:id/close` | `shifts.operate` | إغلاق الوردية بالنقد المعدود ومجموع جهاز مدى إن كُتب، والجواب تقرير الوردية بالفرق |

## Vouchers

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `POST` | `/api/v1/vouchers` | `vouchers.manage` | تسجيل سند قبض أو صرف |
| `GET` | `/api/v1/vouchers` | قراءة `vouchers` | السندات بالتاريخ، الأحدث أولاً |
| `GET` | `/api/v1/vouchers/:id` | قراءة `vouchers` | سند واحد |
| `POST` | `/api/v1/vouchers/:id/void` | `vouchers.manage` | إلغاء سند مع السبب |
| `DELETE` | `/api/v1/vouchers/:id` | `vouchers.manage` | مرفوض دائماً: السندات تُلغى ولا تُحذف |

## Held carts

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `POST` | `/api/v1/held-carts` | `pos.hold` | تعليق طلب |
| `GET` | `/api/v1/held-carts` | قراءة `heldCarts` | الطلبات المعلقة |
| `DELETE` | `/api/v1/held-carts/:id` | `pos.hold` | استرجاع طلب معلق أو حذفه |

## Invoices

| الطريقة | المسار | الصلاحية | الوصف |
|---|---|---|---|
| `POST` | `/api/v1/invoices` | `pos.access` | بيع (يتطلب مفتاح منع التكرار) |
| `GET` | `/api/v1/invoices` | قراءة `invoices` | فواتير البيع والإشعارات الدائنة، الأحدث أولاً، مع الإشعار الذي أرجع كل فاتورة؛ بحث بالرقم أو العميل وفلترة بالتاريخ والنوع وطريقة الدفع |
| `GET` | `/api/v1/invoices/export` | `reports.view` | كل فواتير الدفتر المطابقة للبحث والفلاتر لملف CSV، الأقدم أولاً، حتى 50,000 فاتورة، مع عدد المطابق كله |
| `GET` | `/api/v1/invoices/summary` | قراءة `invoices` | أرقام شاشة المبيعات: مجموع ما تبقيه فلاتر الدفتر من كل الفواتير بعد المرتجعات، والربح من تكلفة لحظة البيع لمن يحق له رؤية التكلفة |
| `GET` | `/api/v1/invoices/analytics` | قراءة `invoices` | تحليلات شاشة المبيعات لفلاتر الدفتر: كل يوم عمل وكل صنف بعد المرتجعات، والتكلفة والربح لمن يحق له |
| `GET` | `/api/v1/invoices/by-customer` | قراءة `invoices` | لكل عميل: عدد فواتير البيع وصافي مشترياته بعد المرتجعات، من كل فواتيره |
| `GET` | `/api/v1/invoices/:id` | قراءة `invoices` | فاتورة واحدة |
| `POST` | `/api/v1/invoices/:id/credit-note` | `sales.return` | إشعار دائن لفاتورة كاملة مرة واحدة (دون إرجاع المخزون) |

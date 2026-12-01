# ROB RUN — แผนงานรอคำสั่ง `tkpts`

## สถานะ

โค้ดสำหรับ TKPTS อยู่ใน working tree และการทดสอบ Node ผ่าน 42 รายการ ดู [คู่มือ deploy และกู้คืน](docs/TKPTS_OPERATIONS.md) ก่อนเปิดใช้งานจริง การรัน Chrome, การกู้ฐานข้อมูลบน staging, ผล CI, การวัดจากภาพเกมจริง และการ deploy ยังรอยืนยัน

เมื่อผู้ใช้พิมพ์คำสั่ง `tkpts` ให้ถือว่าอนุมัติให้เริ่มดำเนินการทุกหัวข้อในเอกสารนี้เป็นงานชุดเดียว โดยตรวจสภาพโปรเจกต์ล่าสุดก่อนเริ่ม และรายงานจุดที่ต้องใช้บัญชีหรือสิทธิ์ของผู้ใช้แยกต่างหาก

## เป้าหมาย

ยกระดับ ROB RUN Assistant จากเว็บข้อมูลและ scanner บนเครื่องเดียว ให้เป็นระบบที่เชื่อถือได้ ใช้งานข้ามอุปกรณ์ได้ ปรับปรุงความแม่นยำจากข้อมูลจริงได้ และดูแลการ deploy ได้อย่างปลอดภัย

## ขอบเขตงาน

### 1. Scanner feedback และคลังผลแก้ไขส่วนกลาง

- บันทึกการแก้ไขผลสแกนจากผู้ใช้ใน Supabase แทนการเก็บเฉพาะใน browser
- เก็บข้อมูลที่จำเป็นต่อการวิเคราะห์: ไอเท็มที่ระบบเดา, ไอเท็มที่ผู้ใช้เลือก, confidence/alternatives, เวอร์ชันข้อมูลเกม, เวลา และภาพ tile เฉพาะเมื่อผู้ใช้ยินยอม
- มีการป้องกันข้อมูลซ้ำ, จำกัดขนาด/ชนิดไฟล์ภาพ, และไม่บันทึกภาพทั้งหน้าจอโดยอัตโนมัติ
- สร้างหน้า admin สำหรับค้นหา/กรอง feedback, ดูไอเท็มที่ผิดบ่อย และ export ข้อมูลเพื่อปรับ reference icons หรือ threshold
- คงการดาวน์โหลด correction report แบบเดิมไว้เป็นทางเลือกสำรอง

### 2. Cloud sync และสำรองข้อมูลผู้ใช้

- ย้ายความคืบหน้า Collection, ของที่ผู้ใช้ติ๊ก, และการตั้งค่าที่เหมาะสมจาก `localStorage` ไปเก็บตามบัญชีผู้ใช้ใน Supabase
- โหลดข้อมูลจาก cloud หลัง login และซิงก์การเปลี่ยนแปลงอย่างปลอดภัย โดยกำหนดกติกาเมื่อผู้ใช้เปิดหลายอุปกรณ์พร้อมกัน
- รองรับ export/import เป็น JSON เพื่อให้ผู้ใช้สำรองและกู้คืนข้อมูลได้ด้วยตนเอง
- คง local cache สำหรับกรณี offline หรือ Supabase ขัดข้อง พร้อมแจ้งสถานะการซิงก์ให้ชัดเจน

### 3. ชุดทดสอบ Scanner ด้วยภาพเกมจริง

- กำหนดรูปแบบและขั้นตอนรับภาพทดสอบจริง โดยขออนุญาตก่อนนำภาพไปใช้ใน test fixture
- ครอบคลุมความละเอียดจอ, UI scale, ภาษา, theme, หน้าตู้/กระเป๋า, ภาพเบลอ และสถานการณ์ Live ที่เคลื่อนไหว
- เพิ่มตัวชี้วัด accuracy, false positive/negative, เวลา scan และรายการที่ confidence ต่ำ
- ทำ browser-canvas integration test ให้รันได้ใน CI หรือเครื่องที่อนุญาต Chrome และเก็บผลการรันไว้
- ห้ามอ้างว่าระบบแม่นยำกับภาพเกมจริงจนกว่าจะมีชุดข้อมูลและผลวัดรองรับ

### 4. จัดการข้อมูลเกมแบบแยกเวอร์ชัน

- ย้าย catalog/item data ขนาดใหญ่ที่ฝังใน `robrun_planner.html` ไปเป็นไฟล์ข้อมูลแยกที่มี schema ชัดเจน
- ระบุ game build, วันที่อัปเดต และเวอร์ชัน dataset ในหน้าเว็บ
- เพิ่ม validation ก่อน publish: id ซ้ำ, รูปอ้างอิงหาย, ราคาหรือ recipe ไม่ถูกต้อง, และความสัมพันธ์ Collection ไม่ครบ
- จัดทำขั้นตอนอัปเดตข้อมูลและ changelog เพื่อให้แก้ราคา/เพิ่มไอเท็มได้อย่างตรวจสอบย้อนกลับได้
- เก็บ compatibility layer เท่าที่จำเป็นเพื่อไม่ทำให้ scanner และ UI เดิมเสีย

### 5. ความปลอดภัยและการดูแลบัญชี

- เพิ่ม rate limiting สำหรับ login และ register พร้อมข้อความผิดพลาดที่ไม่เปิดเผยว่าชื่อผู้ใช้ใดมีอยู่
- ทบทวน cookie/session flags, CSRF protection สำหรับคำขอที่เปลี่ยนข้อมูล, header ความปลอดภัย และ validation ของ request body
- บันทึก audit log สำหรับการเปลี่ยน role, ปิด/แบนบัญชี, reset password และการกระทำ admin สำคัญ
- กำหนด retention ของ log และห้ามบันทึกรหัสผ่าน, session token หรือ Supabase secret ลง log
- จัดทำแนวทาง backup/restore Supabase และทดสอบขั้นตอนกู้คืนก่อนประกาศว่าใช้ production ได้

### 6. Monitoring, CI และความน่าเชื่อถือของการ deploy

- เพิ่ม endpoint health/readiness ที่ไม่เปิดข้อมูลสำคัญ และตรวจสอบการเชื่อมต่อฐานข้อมูลอย่างเหมาะสม
- เพิ่ม structured error logging พร้อม request correlation ที่ไม่เก็บความลับหรือข้อมูลส่วนบุคคลเกินจำเป็น
- ตั้ง GitHub Actions ให้รัน Node regression tests, data validation และ lint/syntax checks ทุก pull request และก่อน deploy
- เพิ่ม browser integration test ใน environment ที่รองรับ Chrome; แยกงานนี้จาก test ปกติที่ไม่ควรต้องใช้ Chrome
- บันทึกสถานะบริการและคู่มือรับมือปัญหา Render/Supabase เพื่อให้ดูแลต่อได้

### 7. Workflow ช่วยวางแผนการเล่น

- เพิ่ม workflow “เตรียมตัวก่อนปล้น” โดยรวมข้อมูลสถานที่, กุญแจ/อุปกรณ์ที่ต้องใช้, recipe barter, Collection ที่ขาด และมูลค่าประมาณการ
- ให้ผู้ใช้เลือกสถานที่หรือเป้าหมาย แล้วสร้าง checklist ที่ติ๊กได้และบันทึกตามบัญชี
- เชื่อมผล scanner เข้ากับ Collection และ checklist โดยไม่สรุปอัตโนมัติในกรณี confidence ต่ำ
- ออกแบบให้ใช้งานง่ายบนจอเล็ก และไม่ทำให้หน้าเดิมซับซ้อนเกินไป

## ลำดับดำเนินการเมื่อได้รับคำสั่ง `tkpts`

1. ตรวจ working tree, schema และ tests ปัจจุบัน; รักษาการแก้ไขที่มีอยู่แล้วของผู้ใช้
2. ออกแบบและทำ migration สำหรับ feedback, user progress, sync metadata และ audit log พร้อม RLS/สิทธิ์ที่ถูกต้อง
3. ทำ API ฝั่ง server และ UI cloud sync/export/import รวมถึงหน้า admin feedback
4. แยกและ validate game dataset โดยรักษาการทำงานเดิม
5. เพิ่ม security controls, health check, logging และคู่มือ backup/restore
6. ทำ workflow เตรียมตัวก่อนปล้น
7. เพิ่ม unit, integration, migration และ browser tests; ตั้ง CI ตามสิทธิ์ที่มี
8. รันการตรวจสอบทั้งหมด, อัปเดตเอกสาร deploy/handoff และสรุปสิ่งที่ผู้ใช้ต้องทำเองใน Supabase, Render หรือ GitHub

## เงื่อนไขที่อาจต้องให้ผู้ใช้ดำเนินการ

- อนุมัติและรัน Supabase migrations ใน project จริง
- ตั้งค่า GitHub Actions secrets หรือเชื่อม GitHub repository หากต้องเปิด CI
- ให้สิทธิ์/สภาพแวดล้อม Chrome สำหรับ browser integration tests
- ให้ภาพเกมจริงที่อนุญาตให้นำมาใช้ทดสอบ หากต้องการวัดความแม่นยำในโลกจริง
- ตัดสินใจนโยบาย retention สำหรับภาพ correction feedback และ audit log หากมีข้อมูลผู้ใช้งานจริง

## เกณฑ์เสร็จงาน

- ผู้ใช้เดิมใช้งาน Collection และค่าตั้งได้ข้ามอุปกรณ์ พร้อม export/import และสถานะ sync
- Feedback scanner ถูกจัดเก็บและตรวจสอบโดย admin ได้อย่างปลอดภัย
- Dataset อัปเดตได้โดยไม่ต้องแก้ HTML ก้อนใหญ่ และผ่าน validation
- มีการทดสอบอัตโนมัติครอบคลุมการเปลี่ยนแปลง พร้อมผล browser test ใน environment ที่รองรับ
- มี health check, logging ที่ปลอดภัย, เอกสาร backup/restore และมาตรการพื้นฐานป้องกันบัญชี
- Workflow เตรียมตัวก่อนปล้นใช้ข้อมูลที่มีอยู่ร่วมกันได้จริง

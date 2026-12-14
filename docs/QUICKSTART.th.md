# เริ่มใช้งาน StackCabin

รุ่นนี้เป็นรุ่นพัฒนา 0.1.0 มีผลทดสอบบน Windows x64, Ubuntu และ macOS อ่านขอบเขตและงานก่อนเปิดตัว
ได้ใน [รายงานสถานะ](IMPLEMENTATION_STATUS.md)

## ติดตั้งบน Windows

เลือก run ล่าสุดที่สำเร็จและยังมีไฟล์ให้ดาวน์โหลดจาก
[Build and verify development installers](https://github.com/Sakeerin/StackCabin/actions/workflows/preview-installers.yml)
หรือดู [วิธีค้นหาชุดที่ยังไม่หมดอายุ](PREVIEW_INSTALLERS.md)
ชุดวันที่ 12 ธันวาคม 2026 จาก commit `12cb876` ผ่านครบทั้งสี่เป้าหมายใน
[run 48927688108](https://github.com/Sakeerin/StackCabin/actions/runs/48927688108) และเก็บถึงวันที่ 19 ธันวาคม
เลือก Artifact `development-installers-windows-latest` แล้วแตก ZIP และตรวจไฟล์
ตาม `SHA256SUMS.txt` ไฟล์ติดตั้งอยู่ในโฟลเดอร์ `nsis/` ส่วนแพ็กเกจจากการ build เอง
อยู่ใน `target/release/bundle/nsis/` Artifact เก็บไว้ 7 วัน

แบบออนไลน์: เปิด `StackCabin_0.1.0_x64-setup.exe` ใน
โฟลเดอร์แพ็กเกจที่เลือก แล้วติดตั้ง runtime ที่ต้องการจากหน้า Runtimes
ตัวติดตั้งรวม Visual C++ x64 ที่ตรึงเวอร์ชันและตรวจลายเซ็น Microsoft ไว้แล้ว
หากต้องติดตั้งหรืออัปเดตส่วนนี้ Windows อาจขอสิทธิ์ผู้ดูแลระบบ ส่วน WebView2
จะดาวน์โหลดเมื่อเครื่องยังไม่มี

แบบออฟไลน์: คัดลอกโฟลเดอร์ `artifacts/offline-windows-x64` ทั้งโฟลเดอร์ไปยัง
เครื่องปลายทาง ตรวจสอบไฟล์ทั้งชุดโดยยังไม่ติดตั้งอะไรได้ด้วยคำสั่ง:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./artifacts/offline-windows-x64/Install-StackCabin.ps1 -CheckOnly
```

หากอยู่ในโฟลเดอร์ชุดออฟไลน์แล้ว ใช้ `-File ./Install-StackCabin.ps1` ได้
ผลลัพธ์เป็น JSON แสดงการตรวจไฟล์ จำนวน runtime และเวอร์ชัน Visual C++ / WebView2
ที่ติดตั้งอยู่ โดยไม่เปิดตัวติดตั้งและไม่ต้องมี Node.js ในเครื่องปลายทาง
เมื่อพร้อมติดตั้ง ให้เปิด `Install.cmd` ตัวช่วยจะตรวจ checksum ของไฟล์ทั้งหมด
รวมถึง runtime และลายเซ็น Microsoft ของ prerequisites ก่อนติดตั้ง
Visual C++ กับ WebView2 ที่จำเป็น แล้วเปิดตัวติดตั้ง StackCabin
Windows อาจขอสิทธิ์ผู้ดูแลระบบสำหรับส่วนประกอบของ Microsoft
หลังเปิดแอป เลือก Runtimes → Install from offline pack แล้วเลือกโฟลเดอร์ชุดออฟไลน์

ชุดที่เก็บอยู่ใน workspace ยังเป็นชุดวันที่ 4 พฤศจิกายน 2026 ใช้ตัวติดตั้งจาก source `7097c79`
และตรวจครบ 11 runtime แล้ว การตรวจ checksum นี้ตรวจความครบถ้วนของไฟล์
ส่วนการตรวจลายเซ็น catalog ของ runtime จะทำอีกครั้งโดยแอปก่อนติดตั้ง

สำหรับผู้พัฒนาที่ประกอบชุด runtime ใหม่ คำสั่ง `scripts/offline-pack.mjs` จะไม่เขียนทับ
โฟลเดอร์เดิม ให้เลือก `--output=<โฟลเดอร์ใหม่>` โดยโฟลเดอร์แม่ต้องมีอยู่แล้ว
ใช้ `--offline --cache=<โฟลเดอร์ชุดเดิมหรือ cache>` เพื่อประกอบโดยไม่ดาวน์โหลดเพิ่ม
หากไฟล์ขาดหรือ checksum ผิด คำสั่งจะหยุด และเขียน `RUNTIME_PACK_RECEIPT.json`
เป็นไฟล์สุดท้ายเมื่อสำเร็จเท่านั้น บันทึกความครบถ้วนนี้ครอบคลุม catalog และ runtime
ส่วนการตรวจตัวติดตั้ง Windows กับ prerequisites ใช้ manifest ของชุดเต็มอีกชั้นหนึ่ง

ชุดออฟไลน์วันที่ 12 ธันวาคม 2026 ดาวน์โหลดได้จาก
[run 48960155962](https://github.com/Sakeerin/StackCabin/actions/runs/48960155962)
เลือก `development-offline-windows-x64` แล้วใช้โฟลเดอร์ `offline-windows-x64/`
หลังแตก ZIP ชุดนี้ใช้ตัวติดตั้งจาก commit `12cb876` และเก็บถึงวันที่ 19 ธันวาคม
ผ่านการติดตั้งจริง ตรวจ runtime 11 รายการ สำรอง/กู้คืนฐานข้อมูล และเปิดข้อมูลเดิม
บน GitHub runner แล้ว ผลทดสอบอยู่ใน `windows-offline-installation-evidence`
ส่วนการรับรองเครื่องสะอาดยังต้องทดสอบตาม [คู่มือ VM](VM_ACCEPTANCE.md)

สำหรับทดสอบ Windows 10/11 บน VM ให้ใช้
[เครื่องมือทดสอบ](https://github.com/Sakeerin/StackCabin/actions/runs/48960199006/artifacts/16610698274)
คู่กับ [ตัวติดตั้ง Windows](https://github.com/Sakeerin/StackCabin/actions/runs/48927688108/artifacts/16597260137)
และ [ชุดออฟไลน์](https://github.com/Sakeerin/StackCabin/actions/runs/48960155962/artifacts/16611205255)
ทั้งสามไฟล์ใช้โค้ดแอปจาก commit `12cb876` และดาวน์โหลดได้ถึงวันที่ 19 ธันวาคม 2026
เก็บ ZIP ต้นฉบับทั้งสามไว้ในโฟลเดอร์เดียวกัน ตั้งชื่อไฟล์ตามรายการด้านล่าง
และบันทึกรายการนี้เป็น `SHA256SUMS.txt` ในโฟลเดอร์นั้น

```text
66b92e4022e745ec47ab9868195deb68141e2be138191e317d2133f32c53e442  windows-installer.zip
aff12ba2a21ca1ef2f925af541217e963ab1d0366a05916b6a2d0a38800ace62  windows-offline.zip
8cc8fee945aa021a049ea61ce49bad746bc3547ba5070015e52eeb272dd6bd3a  windows-vm-acceptance.zip
```

จากโฟลเดอร์ซอร์สของ StackCabin บนเครื่องเตรียมชุดทดสอบที่มี Python 3.11 ขึ้นไป
ให้รันคำสั่งนี้ก่อนแตก ZIP ตัวอย่างใช้โฟลเดอร์ของชุดวันที่ 12 ธันวาคม

```powershell
python .github/scripts/verify-windows-vm-kit.py artifacts/windows-vm-kit-20261212
```

คำสั่งนี้อ่าน ZIP โดยตรง ตรวจว่า manifest ของชุดออฟไลน์ตรงกับรายงานที่ได้ตอนสร้างชุด
แล้วตรวจขนาดและ SHA-256 ของทุกไฟล์ในรายการ หากไฟล์ขาดหรือข้อมูลไม่ตรง ให้ดูชื่อไฟล์ที่รายงาน
เมื่อผ่าน คำสั่งจะแสดง run ID และ commit ของตัวติดตั้งที่จับคู่ได้ ให้บันทึกสองค่านี้ไว้กับผลทดสอบบน VM

สร้างชุดออฟไลน์ใหม่ที่ดาวน์โหลดจาก GitHub ได้ด้วย workflow
**Build and verify the Windows offline bundle** โดยกรอก run ID ของ
**Build and verify development installers** ที่สำเร็จแล้วและโค้ดแอปยังตรงกัน
เมื่อ workflow สำเร็จ ดาวน์โหลด Artifact `development-offline-windows-x64`
แล้วแตก ZIP ใช้โฟลเดอร์ `offline-windows-x64/` สำหรับติดตั้ง และเก็บ
`offline-evidence/` ที่มาคู่กันไว้ตรวจแหล่งที่มาและผลตรวจสอบ Artifact เก็บไว้ 7 วัน
หากต้องการดูหลักฐานอย่างเดียว ดาวน์โหลด `windows-offline-verification` ได้
ในนั้นมี `ARTIFACT_RECEIPT.json` ระบุ URL และ SHA-256 ของ ZIP ชุดเต็ม
หากแพ็กเกจต้นทางหมดอายุหรือโค้ดแอปเปลี่ยน ต้อง build ตัวติดตั้ง Windows ใหม่ก่อน
job แรกของ workflow รวมและตรวจไฟล์โดยไม่เปิดตัวติดตั้ง จากนั้น job แยกจะดาวน์โหลด
ชุดที่สร้างแล้ว ติดตั้งและเปิดแอปจริงบนเครื่อง Windows ชั่วคราวของ GitHub พร้อม
ทดสอบ runtime และฐานข้อมูลจากชุดออฟไลน์ ดูผลใน `windows-offline-installation-evidence`
การทดสอบนี้ใช้เครื่องที่มีซอฟต์แวร์เตรียมไว้แล้ว และยังต้องทดสอบเครื่องสะอาดตาม
[คู่มือ VM](VM_ACCEPTANCE.md)

หากต้องการเลือกโฟลเดอร์ติดตั้ง ใช้ `-InstallDirectory` พร้อมพาธเต็มของ Windows
และเพิ่ม `-Silent` เพื่อให้ตัวติดตั้ง StackCabin ทำงานแบบเงียบ ส่วน prerequisites
ของ Microsoft ยังอาจขอสิทธิ์ผู้ดูแลระบบหรือแจ้งให้รีสตาร์ต ห้ามใช้สองตัวเลือกนี้
ร่วมกับ `-CheckOnly`

ตัวแอปรุ่นพัฒนายังไม่ได้ลงลายเซ็นสำหรับเผยแพร่สาธารณะ การติดตั้งและอัปเกรดบน
เครื่องสะอาดยังต้องผ่านการรับรองตามรายการในรายงานสถานะ

## แพ็กเกจทดลองสำหรับ Linux และ macOS

ใน GitHub Actions ใช้ workflow **Build and verify development installers** เพื่อ
สร้างแพ็กเกจทดลอง เลือก target เฉพาะระบบได้ ไฟล์อยู่ใน Artifacts ของแต่ละ run
และเก็บไว้ 7 วัน แพ็กเกจเหล่านี้ยังไม่ได้เผยแพร่เป็น release สาธารณะ

Linux มี `.deb` และ `.AppImage` โดยชุดวันที่ 12 ธันวาคมที่สร้างบน Ubuntu 22.04 ผ่านการเปิดแอป
บน Ubuntu 24.04 แล้ว ([ผลทดสอบ](https://github.com/Sakeerin/StackCabin/actions/runs/48929814734))
การรัน AppImage บนเครื่องที่ไม่มี FUSE ใช้:

```sh
chmod +x StackCabin_*.AppImage
APPIMAGE_EXTRACT_AND_RUN=1 ./StackCabin_*.AppImage
```

macOS แยก `.dmg` สำหรับ Apple Silicon และ Intel เครื่องทดสอบ macOS 15 ทั้งสองสถาปัตยกรรม
เปิด DMG วันที่ 12 ธันวาคม คัดลอกแอปออกมาและเปิดใช้งานสำเร็จ ส่วนผล macOS 14 เมื่อ 1 พฤศจิกายนเป็นของแพ็กเกจ
source `2b3836e` รุ่นก่อน ทั้ง Apple Silicon และแพ็กเกจ Intel ผ่าน Rosetta
แพ็กเกจปัจจุบันยังต้องตรวจ macOS 14 บนเครื่องทดสอบที่ดูแลเอง
ผลทดสอบพร้อมขอบเขตรวมไว้ใน
[รายงานสถานะ](IMPLEMENTATION_STATUS.md)
Node.js และเว็บ Static ใช้ catalog ปัจจุบันได้
ส่วน PHP/ฐานข้อมูลบน Unix จะเพิ่มเข้า catalog หลังแพ็กเกจผ่านการตรวจและมีแหล่งดาวน์โหลดจริง

## ทดสอบ PHP และฐานข้อมูลบน Linux/macOS ด้วย StackCabin QA

ดาวน์โหลดชุดวันที่ 2 พฤศจิกายนจาก
[QA build นี้](https://github.com/Sakeerin/StackCabin/actions/runs/41389144691)
หรือใช้ workflow **Build Unix QA desktop installers with offline runtimes** เพื่อสร้าง
**StackCabin QA** พร้อม PHP 8.4/8.5, Node.js 22/24, MariaDB, PostgreSQL และเครื่องมือที่ตรงกัน
ระบุ `source_run` ของ **Verify the combined native stack** ที่เปิด `package_qa=true`
และมีชุดทดสอบครบสำหรับระบบที่เลือก ชุดปัจจุบันใช้ producer `41387839639`
เมื่อแพ็กเกจ native หมดอายุ ให้ build ใหม่และปรับ `.github/native-test-builds.json` ก่อน
เลือก `linux`, `macos-arm64` หรือ `macos-x64` ให้ตรงกับเครื่อง ไฟล์อยู่ใน Artifact
ชื่อ `desktop-qa-*` และเก็บไว้ 7 วัน
งานบน GitHub ใช้ macOS 15 สำหรับทั้งสองสถาปัตยกรรม ส่วน macOS 14 ต้องตรวจบนเครื่องทดสอบที่ดูแลเอง

1. ดาวน์โหลด `.tar.gz` พร้อม `.sha256` ตรวจ checksum แล้วแตกไฟล์
2. ตรวจไฟล์ติดตั้งตาม `installers/SHA256SUMS.txt` จากนั้นติดตั้ง `.deb`/เปิด AppImage
   หรือคัดลอก **StackCabin QA.app** จาก `.dmg`
3. เปิดแอปด้วยบัญชีผู้ใช้ปกติ และปลดล็อก Keychain/Secret Service ของระบบ
4. เปิด Runtimes → Install from offline pack เลือกโฟลเดอร์ `offline` จากชุดเดียวกัน
   แล้วติดตั้งภาษาและเครื่องมือที่ต้องการก่อนสร้างหรือตั้งค่าโปรเจกต์
5. สร้าง/นำเข้าโปรเจกต์ ตรวจโค้ดก่อนให้ Trust แล้วทดสอบ Start, SQL และ backup/restore

รุ่น QA มีป้ายบอกในหน้าจอ และใช้ executable, โฟลเดอร์ข้อมูล และพื้นที่เก็บ credentials
แยกจากแอปปกติ ต้องเก็บตัวติดตั้งกับโฟลเดอร์ออฟไลน์ที่มาคู่กันไว้เสมอ
ชุดนี้ยังไม่ได้ลงลายเซ็นเพื่อเผยแพร่สาธารณะหรือ notarize บน macOS และไม่รวม
dependencies ของ npm/Composer หรือ prerequisite ของ Linux ทุกแพ็กเกจ
ดู [รายละเอียดชุด QA](QA_DESKTOP.md) และผลทดสอบแต่ละระบบในรายงานสถานะ

สำหรับผู้ทดสอบ VM มี [คู่มือรับรองเครื่องสะอาด](VM_ACCEPTANCE.md) และ workflow
สร้างชุดทดสอบ Windows แบบพกพาที่ใช้ runtime ของ StackCabin โดยไม่ต้องติดตั้ง Rust/Node/PHP ของระบบ

## โปรเจกต์แรก

1. กด New project เลือกโฟลเดอร์แม่ ชื่อ และ template หรือ Import project เพื่อนำเข้าโฟลเดอร์เดิม
2. เลือกเวอร์ชัน PHP หรือ Node.js ก่อนกดสร้างหรือนำเข้าโปรเจกต์
   หากโปรเจกต์ใช้ทั้งสองภาษา เลือกเวอร์ชันแยกกันได้ หน้าจอจะแสดงรายการติดตั้งตามที่เลือก
   จะให้ Trust ภายหลังก็ได้ และเปลี่ยนเวอร์ชันได้ในแท็บ Configuration
   สำหรับการนำเข้า แอปใช้ค่าจาก `stackcabin.json` ก่อน หากยังไม่มีไฟล์นี้
   แอปอ่านเวอร์ชัน Node.js จาก `.nvmrc` ก่อน `.node-version` และอ่าน PHP จาก `.php-version`
   ในโฟลเดอร์ที่เลือก รองรับตัวเลข เช่น `22`, `v22.12.0` และ `8.4`
   หากพบเพียงชื่ออย่าง `lts/*` แอปใช้ค่าเริ่มต้นของเทมเพลต
   หากเวอร์ชันที่ระบุไม่มีในแค็ตตาล็อก คุณเลือกเวอร์ชันอื่นในหน้าตรวจสอบได้
3. เลือก Set up runtimes ตรวจรายการเวอร์ชันและสถานะ แล้วกด Continue
   หากยังไม่มีแพ็กเกจบางตัวสำหรับระบบนี้ แอปจะไม่เริ่มดาวน์โหลดส่วนที่เหลือไปก่อน
4. เลือก Install dependencies ตรวจคำสั่งและโฟลเดอร์ที่จะรัน ให้ Trust หากยังไม่ได้ให้
   แล้วกด Continue แอปจะบันทึกความเชื่อถือก่อนเริ่มคำสั่ง
   สำหรับโปรเจกต์ที่ใช้ npm หากในโฟลเดอร์มี `package-lock.json` หรือ `npm-shrinkwrap.json`
   แอปจะใช้ `npm ci` เพื่อติดตั้งตามเวอร์ชันที่ล็อกไว้ หากไม่มีทั้งสองไฟล์ แอปจะใช้ `npm install`
5. กด Start ดูสถานะและ log แล้วเปิด URL ของโปรเจกต์
6. หากชื่อ `.localhost` ใช้งานไม่ได้ ใช้ URL สำรอง `http://127.0.0.1:...` ในรายละเอียดโปรเจกต์

หากโปรเซสหนึ่งหยุดทำงานขณะที่โปรเซสอื่นยังรันอยู่ การ์ดโปรเจกต์จะแสดง **ต้องตรวจสอบ**
กด **เริ่มใหม่ (Restart)** บนการ์ดหรือในหน้ารายละเอียด เพื่อเปิดโปรเซสทั้งหมดอีกครั้งด้วย runtime ที่เลือกไว้
หากต้องการแก้การตั้งค่าหรือติดตั้ง dependencies ให้กด **หยุด (Stop)** ก่อน
หน้ารายละเอียดแสดงข้อผิดพลาดของแต่ละโปรเซส และแท็บ **บันทึกการทำงาน (Logs)** แสดงเหตุการณ์ตามลำดับ

การติดตั้ง dependencies ของ Laravel/npm/Composer อาจต้องใช้อินเทอร์เน็ต
โปรเจกต์ที่ไม่ต้องติดตั้ง dependencies เช่น Static สามารถให้ Trust ในแท็บ Configuration
ก่อนกด Start การเปิดดูแผนตั้งค่าหรือกด Cancel จะไม่รันสคริปต์หรือติดตั้งเครื่องมือ
ชุดออฟไลน์มี runtime และบริการ ส่วน dependencies ต้องติดตั้งไว้สำหรับระบบนั้น
หรือมี cache ที่พร้อมใช้ โปรเจกต์ที่นำเข้าอาจรันคำสั่งด้วยสิทธิ์ของผู้ใช้ จึงควรตรวจโค้ดก่อนให้ความเชื่อถือ

ระหว่างที่โปรเจกต์หนึ่งกำลังเริ่มทำงาน ติดตั้ง dependencies หรือสำรองข้อมูล
ให้รอจนงานนั้นจบก่อนสั่งงานอื่นกับโปรเจกต์เดียวกัน แอปจะแจ้งหากคำสั่งชนกัน
และยังทำงานกับโปรเจกต์อื่นได้ตามปกติ หากยังไม่ได้ให้ Trust การกด Start
จะไม่เริ่มฐานข้อมูลหรือเปลี่ยนพอร์ตในไฟล์ตั้งค่าโปรเจกต์

## ฐานข้อมูลและ backup

ในแท็บ Database เลือก SQLite, MariaDB หรือ PostgreSQL สำหรับ MariaDB/PostgreSQL
ให้ติดตั้ง runtime ของฐานข้อมูลจาก Runtimes ก่อน แอปสร้าง database/user แยกให้แต่ละโปรเจกต์
และเก็บรหัสผ่านใน Windows Credential Manager, macOS Keychain หรือ Linux Secret Service
โดยส่งค่าการเชื่อมต่อให้ process ผ่าน environment
สามารถใช้ช่อง SQL ทดสอบการสร้างตารางและอ่านข้อมูลได้

เลือก Create backup เพื่อสำรอง source และข้อมูลฐานข้อมูล แอปหยุดโปรเจกต์ชั่วคราว
ระหว่างสำรอง แล้วเริ่มใหม่หากก่อนหน้านั้นกำลังรัน การกู้คืนต้องเลือกโฟลเดอร์ใหม่
และจะสร้างฐานข้อมูล/บัญชีใหม่ ไม่เขียนทับโฟลเดอร์เดิม

ชื่อไฟล์และโฟลเดอร์ภาษาไทยใช้ได้ รวมถึงชื่อที่มีช่องว่าง หากพบชื่อที่เก็บลง ZIP
ของ StackCabin แล้วกู้คืนตามเดิมไม่ได้ เช่น ชื่อไฟล์บน Linux ที่มีเครื่องหมาย `\`
หรือมีไบต์ที่อ่านเป็น UTF-8 ไม่ได้ แอปจะแจ้งพาธและยกเลิกการสำรองครั้งนั้น
เปลี่ยนชื่อที่แจ้งในโปรเจกต์ต้นทางแล้วกด Create backup อีกครั้ง

หากแอปแจ้งว่า `database.dump` หรือการตั้งค่าฐานข้อมูลไม่ตรงกับรายการใน ZIP
แอปจะหยุดก่อนสร้างโฟลเดอร์ปลายทาง ให้เลือกสำเนา ZIP ที่สมบูรณ์
หรือสร้าง backup ใหม่จากโปรเจกต์ต้นทาง แล้วลองกู้คืนไปยังปลายทางเดิมได้

ค่าเริ่มต้นไม่รวม `node_modules`, `vendor`, `.env`, private keys และค่าลับใน manifest
จึงต้องตั้งค่า secrets และติดตั้ง dependencies อีกครั้งหลังการกู้คืน

## การตั้งค่าและการหยุดแอป

เปลี่ยนภาษาและธีมได้ใน Settings เมื่อเปิดตัวเลือก System Tray การปิดหน้าต่าง
จะซ่อนแอปไว้ที่ tray ใช้ Quit StackCabin จากเมนู tray เพื่อหยุดบริการของแอปและออก
การนำโปรเจกต์ออกจากรายการเก็บไฟล์ต้นฉบับไว้

หาก runtime ติดตั้งไม่สำเร็จ ให้ดู Logs และลองติดตั้งใหม่ แอปตรวจ checksum
และไม่แสดงการติดตั้งที่ค้างกลางทางเป็น Installed หาก PostgreSQL แจ้งปัญหาพาธ
ให้ดูคำอธิบายใน log และ [สถาปัตยกรรม](ARCHITECTURE.md)

## พัฒนาจากซอร์ส

ติดตั้ง Node.js, Rust และเครื่องมือระบบตาม [README](../README.md) แล้วรัน:

```sh
npm ci
npm run desktop
```

`npm run dev` เปิดเฉพาะหน้าจอในเบราว์เซอร์ การจัดการไฟล์ runtime และ process ต้องใช้แอป Desktop

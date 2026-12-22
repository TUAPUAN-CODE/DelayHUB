// module.exports = {
//   apps: [
//     // =========================
//     // 1. BACKEND (API + SOCKET)
//     // =========================
//     {
//       name: 'PFCMv2-backend',
//       script: './server.js',
//       instances: 'max',
//       exec_mode: 'cluster',   // 👉 ใช้ PM2 cluster อย่างเดียว
//       autorestart: true,
//       watch: false,
//       max_restarts: 5,
//       restart_delay: 3000,
//       listen_timeout: 8000,
//       kill_timeout: 3000,
//       max_memory_restart: '2048M',
//       node_args: '--max-old-space-size=1024',

//       // 🔥 แนะนำเปิด log ตอนแรก
//       out_file: './logs/backend-out.log',
//       error_file: './logs/backend-error.log',

//       env: {
//         NODE_ENV: 'production',
//       }
//     },

//     // =========================
//     // 2. WORKER (JOB พื้นหลัง)
//     // =========================
//     {
//       name: 'reset-rsrv-worker',
//       script: './resetRSRVWorker.js',
//       instances: 1,
//       exec_mode: 'fork',
//       autorestart: true,
//       watch: false,
//       restart_delay: 3000,
//       max_memory_restart: '512M',

//       out_file: './logs/worker-out.log',
//       error_file: './logs/worker-error.log',

//       env: {
//         NODE_ENV: 'production',
//       }
//     },

//     // =========================
//     // 3. RFID SERVICE (ตัวอ่าน RFID)
//     // =========================
//     // {
//     //   name: 'rfid-reader',
//     //   script: './RFIDc1.js',
//     //   instances: 1,              // ❗ ห้ามหลาย instance (จะชน reader)
//     //   exec_mode: 'fork',         // ❗ ต้อง fork เท่านั้น
//     //   autorestart: true,
//     //   watch: false,
//     //   restart_delay: 3000,
//     //   max_memory_restart: '512M',

//     //   out_file: './logs/rfid-out.log',
//     //   error_file: './logs/rfid-error.log',

//     //   env: {
//     //     NODE_ENV: 'production',
//     //   }
//     // },

//     {
//       name: 'PFCMv2-frontend',
//       script: 'cmd',
//       args: '/c npm run serve-static',
//       cwd: '../frontend',
//       instances: 1,
//       exec_mode: 'fork',
//       autorestart: true,
//       watch: false,
//       restart_delay: 3000,

//       out_file: '../frontend/logs/frontend-out.log',
//       error_file: '../frontend/logs/frontend-error.log',

//       env: {
//         NODE_ENV: 'production'
//       }
//     }

//   ]
// };

module.exports = {
  apps: [
    // =========================
    // 1. BACKEND (API + SOCKET)
    // =========================
    {
      name: 'PFCMv2-backend',
      script: './server.js',
      instances: 'max',
      exec_mode: 'cluster',
      autorestart: true,
      watch: false,
      max_restarts: 5,
      restart_delay: 3000,
      listen_timeout: 8000,
      kill_timeout: 3000,
      max_memory_restart: '2048M',
      node_args: '--max-old-space-size=1024',

      // log จริงที่ logs/ (รวมไฟล์เดียวต่อแอป เหมือนแอปอื่นด้านล่าง) — มี log JSON ของระบบ (http_5xx / http_slow / slow_query / sql_error) ใช้ไล่ปัญหาตอน DB ช้า
      // เดิมตั้งเป็น 'NUL' (ตั้งใจปิด log) แต่ PM2 รู้จักแค่ 'NULL' กับ '/dev/null' → 'NUL' ถูกมองเป็นชื่อไฟล์ธรรมดา เกิดไฟล์ชื่อ NUL จริงในโฟลเดอร์ที่รัน
      // (git add -A ล้ม และไฟล์โตไม่จำกัด) — ตั้ง pm2-logrotate กันไฟล์โต: pm2 install pm2-logrotate
      out_file: './logs/backend-out.log',
      error_file: './logs/backend-error.log',
      merge_logs: true,

      env: {
        NODE_ENV: 'production',
      }
    },

    // =========================
    // 2. WORKER (JOB พื้นหลัง)
    // =========================
    {
      name: 'reset-rsrv-worker',
      script: './resetRSRVWorker.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      restart_delay: 3000,
      max_memory_restart: '512M',

      out_file: './logs/worker-out.log',
      error_file: './logs/worker-error.log',

      env: {
        NODE_ENV: 'production',
      }
    },

    {
      name: 'pkg-auto-done-worker',
      script: './pkgAutoDoneWorker.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      restart_delay: 3000,
      max_memory_restart: '256M',

      out_file: './logs/pkg-auto-done-out.log',
      error_file: './logs/pkg-auto-done-error.log',

      env: {
        NODE_ENV: 'production',
      }
    },

    {
      name: 'PFCMv2-frontend',
      // รัน serve ด้วย node โดยตรง (เดิม cmd /c npm run serve-static ทำให้มีหน้าต่าง console เด้งขึ้นทุกครั้งที่ start/reload)
      // ค่าเท่ากับ script "serve-static" ใน frontend/package.json: serve -s dist -l 80
      script: 'node_modules/serve/build/main.js',
      args: '-s dist -l 80',
      cwd: '../frontend',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      restart_delay: 3000,

      // ปิด log จริง: serve พิมพ์ทุกคำขอไฟล์ (หลายร้อยบรรทัดต่อหน้า) ไม่มีประโยชน์ — ใช้ '/dev/null' (PM2 บน Windows แปลงเป็น \\.\NUL) ไม่ใช่ 'NUL'
      out_file: '/dev/null',
      error_file: '/dev/null',

      env: {
        NODE_ENV: 'production'
      }
    },

       // =========================
    // RFID SERVICE (RFIDc1) - Reader 1
    // =========================
    {
      name: 'rfidc1-service',
      script: './RFIDc1.js',
      cwd: './',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false ,
      restart_delay: 3000,
      max_memory_restart: '256M',

      out_file: './logs/rfidc1-out.log',
      error_file: './logs/rfidc1-error.log',

      env: {
        NODE_ENV: 'production',
        READER_NO: '1',
        READER_IP: '10.246.145.182',
        READER_PORT: '49152',
        READER_NAME: 'RFID_READER_1',
        READER_DELAY_MINUTES: '10',
      }
    },

    // =========================
    // DELAY ALERT (LINE) — แจ้งกลุ่ม LINE เมื่อวัตถุดิบเปลี่ยนเป็นสีเหลือง/แดง (ต้องตั้ง LINE_CHANNEL_ACCESS_TOKEN + LINE_GROUP_ID ใน .env)
    // =========================
    {
      name: 'delay-alert-worker',
      script: './delayAlertWorker.js',
      instances: 1,                // ❗ ห้ามหลาย instance (จะส่งซ้ำ)
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      restart_delay: 5000,
      max_memory_restart: '512M',

      out_file: './logs/delay-alert-out.log',
      error_file: './logs/delay-alert-error.log',

      env: {
        NODE_ENV: 'production',
      }
    },

    // =========================
    // PRINT AGENT (เครื่องพิมพ์สลิป นอกโปรเจกต์)
    // =========================
    {
      name: 'print-agent',
      script: './server.js',
      // โฟลเดอร์ print-agent ของโปรเจกต์นี้ (อยู่ข้าง backend) — ห้ามชี้ path ที่ไม่มีอยู่จริง ไม่งั้น PM2 จะถอยกลับมารัน server.js ของ backend ซ้ำ
      cwd: require('path').join(__dirname, '..', 'print-agent', 'print-agent'),
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      restart_delay: 3000,
      max_memory_restart: '512M',

      out_file: './logs/print-agent-out.log',
      error_file: './logs/print-agent-error.log',

      env: {
        NODE_ENV: 'production',
        // backend ที่ print-agent ดึงประวัติห้องเย็น/ข้อมูลรถเข็น — ต้องเป็นพอร์ตที่ backend ฟังจริง (PORT ใน backend/.env)
        // เดิมไม่ได้ตั้ง → agent ใช้ค่า default :3000 ซึ่งไม่มีอะไรฟัง (ECONNREFUSED)
        WEB_SERVER_URL: process.env.WEB_SERVER_URL || 'http://127.0.0.1:' + (process.env.PORT || 3001)
      }
    }

  ]
};
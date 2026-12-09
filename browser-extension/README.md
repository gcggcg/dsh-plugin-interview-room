# Interview Room Job Reader (Chrome / Edge)

This companion extension reads **one currently open job-detail page** on **BOSS直聘 (Zhipin)** or **猎聘 (Liepin)** only after you click the extension button. It finds visible “职位描述 / 岗位职责 / 任职要求” sections, shows an editable preview, and sends the text to the paired Interview Room session only after you confirm.

## Install locally

1. In Chrome open `chrome://extensions`; in Edge open `edge://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked / 加载解压缩的扩展程序** and select this `browser-extension` folder.
4. Keep DSH running with the Interview Room plugin enabled. The bridge supports a local DSH origin such as `http://127.0.0.1:<port>` or `http://localhost:<port>` only.

## Pair once for one JD

1. Open a session using the **面试直通室** preset and open the Job panel.
2. Choose **BOSS直聘** or **猎聘**, then click **生成一次性配对信息**. The pairing is bound to that platform: a BOSS pairing only accepts BOSS detail pages, a Liepin pairing only accepts Liepin detail pages.
3. Copy the JSON pairing string shown in Interview Room. In the extension popup, paste it and click **连接面试直通室**. The popup shows which platform this pairing is bound to.
4. The code expires after 5 minutes. The resulting in-memory bridge authorization is bound to this session, expires within 30 minutes, and allows one capture. It can also be revoked from either side. Restarting DSH revokes all in-memory bridge authorizations; generate a new code afterwards. Switching the platform in the Job panel also requires a new pairing.

## Read and analyze a job

1. Sign in on the platform's official site as usual.
2. Open one job's detail page, not the search-results list. Supported detail URLs:
   - BOSS: `/job_detail/<id>` and `/web/geek/job?jobId=<id>`
   - 猎聘: `/job/<digits>.shtml` and `/a/<digits>.shtml`
3. Click the extension icon, then **读取当前职位页**. Only visible DOM sections whose headings look like a job description or requirements are selected (BOSS uses `职位描述`-style sections; Liepin usually has no heading, so the extension falls back to its job-intro container). No page HTML, password, cookie, local/session storage, or other tabs are read.
4. Review/edit the preview, check the confirmation box (replacing a job clears its downstream questions, answers, reports, and optimized resume), then click **发送并分析岗位**. The plugin analyzes it with the current DSH model provider and updates the paired session. If extraction is unsupported or incomplete, the existing manual JD field remains available.

## Data and permissions

- The extension requests only `activeTab`, `scripting`, `storage`, and host access to local `127.0.0.1` / `localhost`; it does not request `cookies`, broad tab access, or all-site access.
- Platform login remains in the browser. The extension does not read or store platform passwords, cookies, or browser storage. Pairing code is one-time; its bridge token lives in extension `storage.session` and Host process memory only.
- The confirmed JD is saved in the current Interview Room session's `.interview-room` state and sent to the configured DSH model provider for analysis. Review the preview before sending.
- No CAPTCHA, anti-bot controls, search-result bulk collection, or background polling of platform pages is implemented.
- BOSS and Liepin may change their page structure; if no visible JD section is found, the extension reports that it could not read the page and the manual paste workflow still works.

This extension is loaded locally from the project folder; it is not automatically installed in your browser when you install the DSH plugin.

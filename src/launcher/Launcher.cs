// Spine -> Frames launcher
//
// A tiny local host for the browser UI. It serves ../web over loopback HTTP,
// injects a per-run token into index.html, and exposes the small file API the
// UI needs (native pickers, asset reads, streaming PNG frames to disk).
//
// Targets .NET Framework 4.x and compiles with the csc.exe that ships with
// Windows, so the portable build needs no SDK, no runtime install and no admin
// rights. Written against C# 5 on purpose: that is what csc 4.0.30319 accepts.
//
// Licensed under the MIT License. See LICENSE at the repository root.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace SpineToFrames
{
    internal sealed class Response
    {
        public int Status;
        public string ContentType;
        public byte[] Body;
        public bool NoStore;

        public Response(int status, string contentType, byte[] body)
        {
            Status = status;
            ContentType = contentType;
            Body = body ?? new byte[0];
            NoStore = true;
        }
    }

    internal sealed class Request
    {
        public string Method;
        public string Path;
        public string Query;
        public readonly Dictionary<string, string> Headers =
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        public byte[] Body = new byte[0];
    }

    // A file or folder the user picked. Relative asset names resolve inside Dir.
    internal sealed class Pick
    {
        public string Dir;
        public string Name;
    }

    // One export session: frames stream in, then finish moves the temp tree into place.
    internal sealed class Job
    {
        public string Id;
        public string Project;
        public string Destination;
        public string Temp;
        public string[] Names;
        public int[] Counts;
    }

    internal static class Program
    {
        private const string Title = "Spine \u2192 Frames";
        private const int FrameDigits = 4;

        private static readonly string Token = Guid.NewGuid().ToString("N");
        private static readonly object Gate = new object();
        private static readonly Dictionary<string, Pick> Picks = new Dictionary<string, Pick>(StringComparer.Ordinal);
        private static readonly Dictionary<string, Job> Jobs = new Dictionary<string, Job>(StringComparer.Ordinal);

        private static string _root;
        private static string _web;
        private static string _outputs;

        [STAThread]
        private static void Main()
        {
            try { Console.OutputEncoding = Encoding.UTF8; }
            catch (Exception) { }
            try { Application.EnableVisualStyles(); }
            catch (Exception) { }

            Console.Title = Title;
            _root = AppDomain.CurrentDomain.BaseDirectory;
            _web = Path.Combine(_root, "web");
            _outputs = Path.Combine(_root, "outputs");

            if (!File.Exists(Path.Combine(_web, "index.html")))
            {
                Console.WriteLine("找不到 web 目录。请把整个压缩包解压后再运行 SpineToFrames.exe。");
                Pause();
                return;
            }

            TcpListener listener;
            try
            {
                listener = new TcpListener(IPAddress.Loopback, 0);
                listener.Start();
            }
            catch (Exception error)
            {
                Console.WriteLine("无法启动本地服务：" + error.Message);
                Pause();
                return;
            }

            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            string url = "http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture) + "/";

            Console.WriteLine(Title);
            Console.WriteLine();
            Console.WriteLine("  界面地址   " + url);
            Console.WriteLine("  输出目录   " + _outputs);
            Console.WriteLine();
            Console.WriteLine("浏览器没有自动打开时，请手动访问上面的地址。");
            Console.WriteLine("关闭此窗口即结束程序。");
            Console.WriteLine();

            OpenBrowser(url);

            while (true)
            {
                TcpClient client;
                try { client = listener.AcceptTcpClient(); }
                catch (Exception error)
                {
                    Log("接受连接失败：" + error.Message);
                    continue;
                }
                ThreadPool.QueueUserWorkItem(HandleClient, client);
            }
        }

        private static void Pause()
        {
            Console.WriteLine();
            Console.Write("按任意键关闭窗口…");
            try { Console.ReadKey(true); }
            catch (Exception) { }
        }

        private static void OpenBrowser(string url)
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(url);
                info.UseShellExecute = true;
                Process.Start(info);
            }
            catch (Exception error)
            {
                Log("无法自动打开浏览器：" + error.Message);
            }
        }

        private static void Log(string message)
        {
            Console.WriteLine("[{0}] {1}", DateTime.Now.ToString("HH:mm:ss", CultureInfo.InvariantCulture), message);
        }

        // ---------------------------------------------------------------- server

        private static void HandleClient(object state)
        {
            TcpClient client = (TcpClient)state;
            try
            {
                client.ReceiveTimeout = 60000;
                client.SendTimeout = 60000;
                using (NetworkStream stream = client.GetStream())
                {
                    Request request = ReadRequest(stream);
                    if (request == null) return;
                    Response response = Route(request);
                    WriteResponse(stream, response);
                    stream.Flush();
                }
            }
            catch (Exception error)
            {
                Log("请求失败：" + error.Message);
            }
            finally
            {
                try { client.Close(); }
                catch (Exception) { }
            }
        }

        private static int FindHeaderEnd(byte[] buffer, int length)
        {
            for (int i = 3; i < length; i++)
            {
                if (buffer[i] == 10 && buffer[i - 1] == 13 && buffer[i - 2] == 10 && buffer[i - 3] == 13)
                    return i - 3;
            }
            return -1;
        }

        private static Request ReadRequest(NetworkStream stream)
        {
            byte[] chunk = new byte[16384];
            MemoryStream received = new MemoryStream();
            int headerEnd = -1;

            while (headerEnd < 0)
            {
                int read = stream.Read(chunk, 0, chunk.Length);
                if (read <= 0) return null;
                received.Write(chunk, 0, read);
                byte[] current = received.GetBuffer();
                headerEnd = FindHeaderEnd(current, (int)received.Length);
                if (headerEnd < 0 && received.Length > 65536) return null;
            }

            byte[] all = received.ToArray();
            string head = Encoding.UTF8.GetString(all, 0, headerEnd);
            string[] lines = head.Split(new string[] { "\r\n" }, StringSplitOptions.None);
            if (lines.Length == 0) return null;

            string[] startLine = lines[0].Split(' ');
            if (startLine.Length < 2) return null;

            Request request = new Request();
            request.Method = startLine[0];
            string target = startLine[1];
            int mark = target.IndexOf('?');
            if (mark >= 0)
            {
                request.Path = target.Substring(0, mark);
                request.Query = target.Substring(mark + 1);
            }
            else
            {
                request.Path = target;
                request.Query = string.Empty;
            }

            for (int i = 1; i < lines.Length; i++)
            {
                int colon = lines[i].IndexOf(':');
                if (colon <= 0) continue;
                string key = lines[i].Substring(0, colon).Trim();
                string value = lines[i].Substring(colon + 1).Trim();
                request.Headers[key] = value;
            }

            int length = 0;
            string declared;
            if (request.Headers.TryGetValue("Content-Length", out declared))
                int.TryParse(declared, NumberStyles.Integer, CultureInfo.InvariantCulture, out length);
            if (length < 0) length = 0;

            byte[] body = new byte[length];
            int bodyStart = headerEnd + 4;
            int buffered = Math.Min(length, all.Length - bodyStart);
            if (buffered > 0) Array.Copy(all, bodyStart, body, 0, buffered);

            int filled = buffered;
            while (filled < length)
            {
                int read = stream.Read(body, filled, length - filled);
                if (read <= 0) break;
                filled += read;
            }
            request.Body = body;
            return request;
        }

        private static void WriteResponse(NetworkStream stream, Response response)
        {
            StringBuilder head = new StringBuilder();
            head.Append("HTTP/1.1 ").Append(response.Status).Append(' ').Append(Reason(response.Status)).Append("\r\n");
            head.Append("Content-Type: ").Append(string.IsNullOrEmpty(response.ContentType) ? "application/octet-stream" : response.ContentType).Append("\r\n");
            head.Append("Content-Length: ").Append(response.Body.Length.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
            head.Append(response.NoStore ? "Cache-Control: no-store\r\n" : "Cache-Control: no-cache\r\n");
            head.Append("Connection: close\r\n");
            head.Append("\r\n");

            byte[] header = Encoding.ASCII.GetBytes(head.ToString());
            stream.Write(header, 0, header.Length);
            if (response.Body.Length > 0) stream.Write(response.Body, 0, response.Body.Length);
        }

        private static string Reason(int status)
        {
            switch (status)
            {
                case 200: return "OK";
                case 204: return "No Content";
                case 400: return "Bad Request";
                case 403: return "Forbidden";
                case 404: return "Not Found";
                case 405: return "Method Not Allowed";
                case 500: return "Internal Server Error";
                default: return "OK";
            }
        }

        // ----------------------------------------------------------------- routes

        private static Response Route(Request request)
        {
            string path = request.Path ?? "/";

            if (path.StartsWith("/api/", StringComparison.Ordinal))
            {
                string token;
                request.Headers.TryGetValue("X-Spine-Token", out token);
                if (!string.Equals(token, Token, StringComparison.Ordinal))
                    return Json(403, "{\"error\":\"访问令牌无效，请刷新页面重试。\"}");
                return RouteApi(request, path.Substring(5));
            }

            return RouteStatic(path);
        }

        private static Response RouteStatic(string path)
        {
            if (path == "/" || path == "/index.html")
            {
                try
                {
                    string html = File.ReadAllText(Path.Combine(_web, "index.html"), Encoding.UTF8);
                    html = html.Replace("{{TOKEN}}", Token);
                    return new Response(200, "text/html; charset=utf-8", Encoding.UTF8.GetBytes(html));
                }
                catch (Exception error)
                {
                    return Json(500, "{\"error\":\"" + Escape("读取界面失败：" + error.Message) + "\"}");
                }
            }

            string relative;
            try { relative = Uri.UnescapeDataString(path.TrimStart('/')); }
            catch (Exception) { relative = path.TrimStart('/'); }
            string full = SafeCombine(_web, relative);
            if (full == null || !File.Exists(full)) return Json(404, "{\"error\":\"找不到文件\"}");

            try
            {
                return new Response(200, ContentType(full), File.ReadAllBytes(full));
            }
            catch (Exception error)
            {
                return Json(500, "{\"error\":\"" + Escape(error.Message) + "\"}");
            }
        }

        private static Response RouteApi(Request request, string endpoint)
        {
            switch (endpoint)
            {
                case "pick": return ApiPick(request);
                case "asset": return ApiAsset(request);
                case "start": return ApiStart(request);
                case "frame": return ApiFrame(request);
                case "finish": return ApiFinish(request);
                case "cancel": return ApiCancel(request);
                case "open": return ApiOpen(request);
                default: return Json(404, "{\"error\":\"未知接口\"}");
            }
        }

        private static Response ApiPick(Request request)
        {
            string kind = Query(request, "kind");

            if (kind == "json" || kind == "atlas")
            {
                bool skeleton = kind == "json";
                string file = OnSta<string>(delegate
                {
                    using (OpenFileDialog dialog = new OpenFileDialog())
                    {
                        dialog.Title = skeleton ? "选择 Spine 骨骼数据" : "选择 Atlas";
                        dialog.Filter = skeleton
                            ? "Spine 骨骼数据 (*.json;*.bytes)|*.json;*.bytes|所有文件 (*.*)|*.*"
                            : "Spine 图集 (*.atlas;*.atlas.txt)|*.atlas;*.atlas.txt|所有文件 (*.*)|*.*";
                        dialog.CheckFileExists = true;
                        return dialog.ShowDialog() == DialogResult.OK ? dialog.FileName : null;
                    }
                });

                if (file == null) return Json(200, "null");

                Pick pick = new Pick();
                pick.Dir = Path.GetDirectoryName(file);
                pick.Name = Path.GetFileName(file);
                string id = Remember(pick);

                StringBuilder json = new StringBuilder();
                json.Append("{\"id\":\"").Append(Escape(id)).Append('"');
                json.Append(",\"name\":\"").Append(Escape(pick.Name)).Append('"');
                json.Append(",\"path\":\"").Append(Escape(file)).Append('"');
                if (skeleton)
                {
                    json.Append(",\"atlases\":[");
                    string[] atlases = FindAtlases(pick.Dir);
                    for (int i = 0; i < atlases.Length; i++)
                    {
                        if (i > 0) json.Append(',');
                        json.Append('"').Append(Escape(atlases[i])).Append('"');
                    }
                    json.Append(']');
                }
                json.Append('}');
                return Json(200, json.ToString());
            }

            if (kind == "output")
            {
                string folder = OnSta<string>(delegate
                {
                    using (FolderBrowserDialog dialog = new FolderBrowserDialog())
                    {
                        dialog.Description = "选择序列帧的保存位置";
                        dialog.ShowNewFolderButton = true;
                        return dialog.ShowDialog() == DialogResult.OK ? dialog.SelectedPath : null;
                    }
                });

                if (folder == null) return Json(200, "null");

                Pick pick = new Pick();
                pick.Dir = folder;
                pick.Name = Path.GetFileName(folder.TrimEnd('\\'));
                string id = Remember(pick);
                return Json(200, "{\"id\":\"" + Escape(id) + "\",\"path\":\"" + Escape(folder) + "\"}");
            }

            return Json(400, "{\"error\":\"未知的选择类型\"}");
        }

        private static string[] FindAtlases(string dir)
        {
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return new string[0];
            List<string> names = new List<string>();
            foreach (string file in Directory.GetFiles(dir))
            {
                string name = Path.GetFileName(file);
                if (name.EndsWith(".atlas", StringComparison.OrdinalIgnoreCase) ||
                    name.EndsWith(".atlas.txt", StringComparison.OrdinalIgnoreCase))
                    names.Add(name);
            }
            names.Sort(StringComparer.OrdinalIgnoreCase);
            return names.ToArray();
        }

        private static Response ApiAsset(Request request)
        {
            string id = Query(request, "id");
            string name = Query(request, "name");
            Pick pick = FindPick(id);
            if (pick == null) return Json(404, "{\"error\":\"素材句柄已失效，请重新导入。\"}");

            string full = SafeCombine(pick.Dir, name);
            if (full == null || !File.Exists(full))
                return Json(404, "{\"error\":\"" + Escape("找不到 " + name) + "\"}");

            try
            {
                return new Response(200, ContentType(full), File.ReadAllBytes(full));
            }
            catch (Exception error)
            {
                return Json(500, "{\"error\":\"" + Escape(error.Message) + "\"}");
            }
        }

        private static Response ApiStart(Request request)
        {
            Dictionary<string, object> body;
            try
            {
                body = JsonParser.Parse(Encoding.UTF8.GetString(request.Body)) as Dictionary<string, object>;
            }
            catch (Exception error)
            {
                return Json(400, "{\"error\":\"" + Escape("请求格式错误：" + error.Message) + "\"}");
            }
            if (body == null) return Json(400, "{\"error\":\"请求缺少内容\"}");

            Job job = new Job();
            job.Id = Guid.NewGuid().ToString("N");
            job.Project = Clean(Name(body, "project"), "project");

            List<object> names = Member(body, "names") as List<object>;
            List<object> counts = Member(body, "counts") as List<object>;
            if (names == null || counts == null || names.Count != counts.Count || names.Count == 0)
                return Json(400, "{\"error\":\"动画列表无效\"}");

            job.Names = new string[names.Count];
            job.Counts = new int[counts.Count];
            for (int i = 0; i < names.Count; i++)
            {
                job.Names[i] = Convert.ToString(names[i], CultureInfo.InvariantCulture);
                job.Counts[i] = Convert.ToInt32(counts[i], CultureInfo.InvariantCulture);
            }

            string destinationId = Name(body, "destination");
            string root = _outputs;
            if (!string.IsNullOrEmpty(destinationId))
            {
                Pick pick = FindPick(destinationId);
                if (pick != null) root = pick.Dir;
            }
            job.Destination = root;

            if (string.IsNullOrEmpty(job.Project)) job.Project = "project";
            job.Temp = Path.Combine(root, ".spinetoframes-" + job.Id);

            try
            {
                Directory.CreateDirectory(job.Temp);
            }
            catch (Exception error)
            {
                return Json(500, "{\"error\":\"" + Escape("无法写入保存位置：" + error.Message) + "\"}");
            }

            lock (Gate) { Jobs[job.Id] = job; }
            return Json(200, "{\"id\":\"" + Escape(job.Id) + "\"}");
        }

        private static Response ApiFrame(Request request)
        {
            Job job;
            lock (Gate) { Jobs.TryGetValue(Query(request, "id") ?? string.Empty, out job); }
            if (job == null) return Json(404, "{\"error\":\"导出任务已结束\"}");

            int animation;
            int frame;
            if (!int.TryParse(Query(request, "animation"), NumberStyles.Integer, CultureInfo.InvariantCulture, out animation) ||
                !int.TryParse(Query(request, "frame"), NumberStyles.Integer, CultureInfo.InvariantCulture, out frame))
                return Json(400, "{\"error\":\"帧参数无效\"}");
            if (animation < 0 || animation >= job.Names.Length) return Json(400, "{\"error\":\"动画序号越界\"}");

            string name = Clean(job.Names[animation], "animation");
            string folder = Path.Combine(job.Temp, name);
            string file = Path.Combine(folder, name + "_" + (frame + 1).ToString(new string('0', FrameDigits), CultureInfo.InvariantCulture) + ".png");

            try
            {
                Directory.CreateDirectory(folder);
                File.WriteAllBytes(file, request.Body);
            }
            catch (Exception error)
            {
                return Json(500, "{\"error\":\"" + Escape("写入帧失败：" + error.Message) + "\"}");
            }

            return Json(200, "{\"ok\":true}");
        }

        private static Response ApiFinish(Request request)
        {
            string id = Query(request, "id") ?? string.Empty;
            Job job;
            lock (Gate)
            {
                Jobs.TryGetValue(id, out job);
                if (job != null) Jobs.Remove(id);
            }
            if (job == null) return Json(404, "{\"error\":\"导出任务已结束\"}");

            int total = 0;
            for (int i = 0; i < job.Counts.Length; i++) total += job.Counts[i];

            try
            {
                string target = UniqueFolder(job.Destination, job.Project);
                Directory.Move(job.Temp, target);
                return Json(200, "{\"project\":\"" + Escape(Path.GetFileName(target)) + "\",\"total\":" + total.ToString(CultureInfo.InvariantCulture) + "}");
            }
            catch (Exception error)
            {
                RemoveTree(job.Temp);
                return Json(500, "{\"error\":\"" + Escape("保存序列帧失败：" + error.Message) + "\"}");
            }
        }

        private static Response ApiCancel(Request request)
        {
            string id = Query(request, "id") ?? string.Empty;
            Job job;
            lock (Gate)
            {
                Jobs.TryGetValue(id, out job);
                if (job != null) Jobs.Remove(id);
            }
            if (job != null) RemoveTree(job.Temp);
            return Json(200, "{\"ok\":true}");
        }

        private static Response ApiOpen(Request request)
        {
            string root = _outputs;
            string destinationId = Query(request, "destination");
            if (!string.IsNullOrEmpty(destinationId))
            {
                Pick pick = FindPick(destinationId);
                if (pick != null) root = pick.Dir;
            }

            string project = Query(request, "project");
            string target = string.IsNullOrEmpty(project) ? root : Path.Combine(root, project);
            if (!Directory.Exists(target)) target = Directory.Exists(root) ? root : _root;

            try
            {
                Process.Start("explorer.exe", "\"" + target + "\"");
            }
            catch (Exception error)
            {
                return Json(500, "{\"error\":\"" + Escape("无法打开文件夹：" + error.Message) + "\"}");
            }
            return Json(200, "{\"ok\":true}");
        }

        // ---------------------------------------------------------------- helpers

        private static string Remember(Pick pick)
        {
            string id = Guid.NewGuid().ToString("N");
            lock (Gate) { Picks[id] = pick; }
            return id;
        }

        private static Pick FindPick(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            lock (Gate)
            {
                Pick pick;
                return Picks.TryGetValue(id, out pick) ? pick : null;
            }
        }

        private static string Query(Request request, string key)
        {
            if (string.IsNullOrEmpty(request.Query)) return null;
            string[] pairs = request.Query.Split('&');
            for (int i = 0; i < pairs.Length; i++)
            {
                int equals = pairs[i].IndexOf('=');
                string name = equals >= 0 ? pairs[i].Substring(0, equals) : pairs[i];
                string value = equals >= 0 ? pairs[i].Substring(equals + 1) : string.Empty;
                try
                {
                    if (!string.Equals(Uri.UnescapeDataString(name), key, StringComparison.Ordinal)) continue;
                    return Uri.UnescapeDataString(value.Replace('+', ' '));
                }
                catch (Exception)
                {
                    return null;
                }
            }
            return null;
        }

        // Resolve a browser-supplied relative name inside baseDir, refusing escapes.
        private static string SafeCombine(string baseDir, string name)
        {
            if (string.IsNullOrEmpty(baseDir) || name == null) return null;
            string relative = name.Replace('/', Path.DirectorySeparatorChar).TrimStart(Path.DirectorySeparatorChar);
            if (relative.Length == 0) return null;
            if (Path.IsPathRooted(relative)) return null;
            foreach (string part in relative.Split(Path.DirectorySeparatorChar))
                if (part == "..") return null;

            try
            {
                string full = Path.GetFullPath(Path.Combine(baseDir, relative));
                string root = Path.GetFullPath(baseDir);
                if (!root.EndsWith(Path.DirectorySeparatorChar.ToString(), StringComparison.Ordinal))
                    root += Path.DirectorySeparatorChar;
                if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return null;
                return full;
            }
            catch (Exception)
            {
                return null;
            }
        }

        private static string Clean(string value, string fallback)
        {
            if (string.IsNullOrEmpty(value)) return fallback;
            StringBuilder builder = new StringBuilder(value.Length);
            char[] invalid = Path.GetInvalidFileNameChars();
            foreach (char letter in value)
            {
                bool bad = false;
                for (int i = 0; i < invalid.Length; i++)
                    if (invalid[i] == letter) { bad = true; break; }
                builder.Append(bad ? '_' : letter);
            }
            string cleaned = builder.ToString().Trim().TrimEnd('.');
            return cleaned.Length == 0 ? fallback : cleaned;
        }

        private static string UniqueFolder(string root, string name)
        {
            Directory.CreateDirectory(root);
            string candidate = Path.Combine(root, name);
            int index = 2;
            while (Directory.Exists(candidate) || File.Exists(candidate))
            {
                candidate = Path.Combine(root, name + "_" + index.ToString(CultureInfo.InvariantCulture));
                index++;
            }
            return candidate;
        }

        private static void RemoveTree(string folder)
        {
            if (string.IsNullOrEmpty(folder) || !Directory.Exists(folder)) return;
            for (int attempt = 0; attempt < 3; attempt++)
            {
                try
                {
                    Directory.Delete(folder, true);
                    return;
                }
                catch (Exception)
                {
                    Thread.Sleep(50);
                }
            }
        }

        private static string Name(Dictionary<string, object> body, string key)
        {
            object value = Member(body, key);
            return value == null ? null : Convert.ToString(value, CultureInfo.InvariantCulture);
        }

        private static object Member(Dictionary<string, object> body, string key)
        {
            object value;
            return body.TryGetValue(key, out value) ? value : null;
        }

        private static T OnSta<T>(Func<T> work)
        {
            T result = default(T);
            Thread thread = new Thread(delegate ()
            {
                try { result = work(); }
                catch (Exception error) { Log("对话框失败：" + error.Message); }
            });
            thread.SetApartmentState(ApartmentState.STA);
            thread.IsBackground = true;
            thread.Start();
            thread.Join();
            return result;
        }

        private static Response Json(int status, string body)
        {
            return new Response(status, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(body));
        }

        private static string Escape(string text)
        {
            if (text == null) return string.Empty;
            StringBuilder builder = new StringBuilder(text.Length + 8);
            foreach (char letter in text)
            {
                switch (letter)
                {
                    case '"': builder.Append("\\\""); break;
                    case '\\': builder.Append("\\\\"); break;
                    case '\n': builder.Append("\\n"); break;
                    case '\r': builder.Append("\\r"); break;
                    case '\t': builder.Append("\\t"); break;
                    default:
                        if (letter < 0x20)
                            builder.Append("\\u").Append(((int)letter).ToString("x4", CultureInfo.InvariantCulture));
                        else
                            builder.Append(letter);
                        break;
                }
            }
            return builder.ToString();
        }

        private static string ContentType(string file)
        {
            string extension = Path.GetExtension(file);
            if (extension == null) return "application/octet-stream";
            switch (extension.ToLowerInvariant())
            {
                case ".html": return "text/html; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".js": return "text/javascript; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".txt": return "text/plain; charset=utf-8";
                case ".atlas": return "text/plain; charset=utf-8";
                case ".png": return "image/png";
                case ".jpg":
                case ".jpeg": return "image/jpeg";
                case ".webp": return "image/webp";
                case ".gif": return "image/gif";
                case ".svg": return "image/svg+xml";
                case ".ico": return "image/x-icon";
                case ".woff2": return "font/woff2";
                default: return "application/octet-stream";
            }
        }
    }

    // Minimal JSON reader: objects, arrays, strings, numbers, booleans, null.
    // Enough for the UI payloads; keeps the launcher free of extra references.
    internal static class JsonParser
    {
        public static object Parse(string text)
        {
            int index = 0;
            object value = ReadValue(text, ref index);
            Skip(text, ref index);
            if (index < text.Length) throw new FormatException("JSON 末尾存在多余内容");
            return value;
        }

        private static void Skip(string text, ref int index)
        {
            while (index < text.Length)
            {
                char letter = text[index];
                if (letter == ' ' || letter == '\t' || letter == '\r' || letter == '\n') index++;
                else break;
            }
        }

        private static object ReadValue(string text, ref int index)
        {
            Skip(text, ref index);
            if (index >= text.Length) throw new FormatException("JSON 意外结束");
            char letter = text[index];
            if (letter == '{') return ReadObject(text, ref index);
            if (letter == '[') return ReadArray(text, ref index);
            if (letter == '"') return ReadString(text, ref index);
            if (letter == 't') { Expect(text, ref index, "true"); return true; }
            if (letter == 'f') { Expect(text, ref index, "false"); return false; }
            if (letter == 'n') { Expect(text, ref index, "null"); return null; }
            return ReadNumber(text, ref index);
        }

        private static void Expect(string text, ref int index, string literal)
        {
            if (index + literal.Length > text.Length ||
                string.CompareOrdinal(text, index, literal, 0, literal.Length) != 0)
                throw new FormatException("JSON 字面量无效");
            index += literal.Length;
        }

        private static Dictionary<string, object> ReadObject(string text, ref int index)
        {
            Dictionary<string, object> result = new Dictionary<string, object>(StringComparer.Ordinal);
            index++;
            Skip(text, ref index);
            if (index < text.Length && text[index] == '}') { index++; return result; }
            while (true)
            {
                Skip(text, ref index);
                if (index >= text.Length || text[index] != '"') throw new FormatException("JSON 键无效");
                string key = ReadString(text, ref index);
                Skip(text, ref index);
                if (index >= text.Length || text[index] != ':') throw new FormatException("JSON 缺少冒号");
                index++;
                result[key] = ReadValue(text, ref index);
                Skip(text, ref index);
                if (index >= text.Length) throw new FormatException("JSON 对象未结束");
                if (text[index] == ',') { index++; continue; }
                if (text[index] == '}') { index++; return result; }
                throw new FormatException("JSON 对象格式错误");
            }
        }

        private static List<object> ReadArray(string text, ref int index)
        {
            List<object> result = new List<object>();
            index++;
            Skip(text, ref index);
            if (index < text.Length && text[index] == ']') { index++; return result; }
            while (true)
            {
                result.Add(ReadValue(text, ref index));
                Skip(text, ref index);
                if (index >= text.Length) throw new FormatException("JSON 数组未结束");
                if (text[index] == ',') { index++; continue; }
                if (text[index] == ']') { index++; return result; }
                throw new FormatException("JSON 数组格式错误");
            }
        }

        private static string ReadString(string text, ref int index)
        {
            StringBuilder builder = new StringBuilder();
            index++;
            while (index < text.Length)
            {
                char letter = text[index++];
                if (letter == '"') return builder.ToString();
                if (letter != '\\') { builder.Append(letter); continue; }
                if (index >= text.Length) break;
                char escape = text[index++];
                switch (escape)
                {
                    case '"': builder.Append('"'); break;
                    case '\\': builder.Append('\\'); break;
                    case '/': builder.Append('/'); break;
                    case 'b': builder.Append('\b'); break;
                    case 'f': builder.Append('\f'); break;
                    case 'n': builder.Append('\n'); break;
                    case 'r': builder.Append('\r'); break;
                    case 't': builder.Append('\t'); break;
                    case 'u':
                        if (index + 4 > text.Length) throw new FormatException("JSON 转义无效");
                        builder.Append((char)int.Parse(text.Substring(index, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture));
                        index += 4;
                        break;
                    default: throw new FormatException("JSON 转义无效");
                }
            }
            throw new FormatException("JSON 字符串未结束");
        }

        private static object ReadNumber(string text, ref int index)
        {
            int start = index;
            while (index < text.Length)
            {
                char letter = text[index];
                if ((letter >= '0' && letter <= '9') || letter == '-' || letter == '+' ||
                    letter == '.' || letter == 'e' || letter == 'E') index++;
                else break;
            }
            if (start == index) throw new FormatException("JSON 数字无效");
            string literal = text.Substring(start, index - start);
            double value;
            if (!double.TryParse(literal, NumberStyles.Float, CultureInfo.InvariantCulture, out value))
                throw new FormatException("JSON 数字无效");
            return value;
        }
    }
}

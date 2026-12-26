using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace RelicTrialTuner
{
    public class RoleStatOverride
    {
        public int baseHp { get; set; }
        public int baseAtk { get; set; }
        public int baseDef { get; set; }
        public int baseMaxMp { get; set; }
    }

    public class BalanceConfig
    {
        public int version { get; set; }
        public string difficulty { get; set; }
        public int maxFloors { get; set; }
        public int soloBoardSize { get; set; }
        public int coopBoardSize { get; set; }
        public int bossMinDistance { get; set; }
        public double emptyClueChance { get; set; }
        public int baseMonstersPerFloor { get; set; }
        public double monstersPerFloorStep { get; set; }
        public int chestsPerFloor { get; set; }
        public int extraKeysPerFloor { get; set; }
        public int startingKeys { get; set; }
        public int monsterAttackInterval { get; set; }
        public int bossAttackInterval { get; set; }
        public double monsterHpMult { get; set; }
        public double monsterAtkMult { get; set; }
        public double bossHpMult { get; set; }
        public double bossAtkMult { get; set; }
        public double epRewardMult { get; set; }
        public int baseXpToLevel { get; set; }
        public int xpStepPerLevel { get; set; }
        public double rarityLevelBonus { get; set; }
        public double rarityFloorBonus { get; set; }
        public Dictionary<string, RoleStatOverride> roleStats { get; set; }
    }

    public class LiveCheatCommand
    {
        public int id { get; set; }
        public string action { get; set; }
        public int value { get; set; }
    }

    public class TunerSyncPayload
    {
        public int revision { get; set; }
        public BalanceConfig config { get; set; }
        public LiveCheatCommand cheat { get; set; }
    }

    public class TunerForm : Form
    {
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly string _configPath;
        private readonly object _syncLock = new object();
        private HttpListener _listener;
        private Thread _serverThread;
        private volatile bool _running = true;

        private BalanceConfig _config;
        private int _revision = 1;
        private int _cheatSeq = 0;
        private LiveCheatCommand _latestCheat = null;

        // Tab 1 - Global & Map
        private ComboBox _cboDifficulty;
        private NumericUpDown _numMaxFloors;
        private NumericUpDown _numSoloSize;
        private NumericUpDown _numCoopSize;
        private NumericUpDown _numBossDist;
        private NumericUpDown _numCluePct;
        private NumericUpDown _numBaseMonsters;
        private NumericUpDown _numMonsterStep;
        private NumericUpDown _numChests;
        private NumericUpDown _numExtraKeys;
        private NumericUpDown _numStartKeys;

        // Tab 2 - Monsters, XP & Rarity Luck
        private NumericUpDown _numMonsterInterval;
        private NumericUpDown _numBossInterval;
        private NumericUpDown _numMonsterHpMult;
        private NumericUpDown _numMonsterAtkMult;
        private NumericUpDown _numBossHpMult;
        private NumericUpDown _numBossAtkMult;
        private NumericUpDown _numEpMult;
        private NumericUpDown _numBaseXp;
        private NumericUpDown _numXpStep;
        private NumericUpDown _numRarityLvBonus;
        private NumericUpDown _numRarityFloorBonus;

        // Tab 3 - 3 Roles Base Stats
        private readonly Dictionary<string, NumericUpDown[]> _roleControls = new Dictionary<string, NumericUpDown[]>();

        // Tab 4 - Live Cheats
        private NumericUpDown _numJumpFloor;

        private Label _lblStatus;

        private static readonly string[][] RoleMeta = new string[][]
        {
            new[] { "warrior", "战士（初始：破阵斩）" },
            new[] { "mage",    "法师（初始：奥术飞弹）" },
            new[] { "cleric",  "牧师（初始：圣光愈合）" },
        };

        private static readonly Color BgDark = Color.FromArgb(20, 16, 13);
        private static readonly Color BgPanel = Color.FromArgb(32, 26, 20);
        private static readonly Color Gold = Color.FromArgb(245, 201, 115);
        private static readonly Color TextMain = Color.FromArgb(241, 230, 210);
        private static readonly Color TextMuted = Color.FromArgb(170, 152, 128);

        public TunerForm()
        {
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            _configPath = Path.Combine(exeDir, "public", "balance-config.json");
            _config = LoadOrDefaultConfig();

            Text = "遗迹试炼 · 数值修改器与实时调试工具 (V0.3)";
            Size = new Size(780, 650);
            MinimumSize = new Size(740, 600);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = BgDark;
            ForeColor = TextMain;
            Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Regular);

            BuildUi();
            PopulateControlsFromConfig(_config);
            StartHttpBridge();
        }

        private BalanceConfig CreatePreset(string difficulty)
        {
            var cfg = new BalanceConfig
            {
                version = 3,
                difficulty = "normal",
                maxFloors = 10,
                soloBoardSize = 7,
                coopBoardSize = 9,
                bossMinDistance = 3,
                emptyClueChance = 0.50,
                baseMonstersPerFloor = 7,
                monstersPerFloorStep = 0.55,
                chestsPerFloor = 2,
                extraKeysPerFloor = 1,
                startingKeys = 0,
                monsterAttackInterval = 1,
                bossAttackInterval = 2,
                monsterHpMult = 1.0,
                monsterAtkMult = 1.0,
                bossHpMult = 1.0,
                bossAtkMult = 1.0,
                epRewardMult = 1.0,
                baseXpToLevel = 30,
                xpStepPerLevel = 16,
                rarityLevelBonus = 1.15,
                rarityFloorBonus = 1.65,
                roleStats = new Dictionary<string, RoleStatOverride>
                {
                    { "warrior", new RoleStatOverride { baseHp = 82, baseAtk = 8, baseDef = 2, baseMaxMp = 7 } },
                    { "mage",    new RoleStatOverride { baseHp = 68, baseAtk = 7, baseDef = 1, baseMaxMp = 9 } },
                    { "cleric",  new RoleStatOverride { baseHp = 74, baseAtk = 7, baseDef = 2, baseMaxMp = 8 } },
                }
            };

            if (difficulty == "easy")
            {
                cfg.difficulty = "easy";
                cfg.emptyClueChance = 0.65;
                cfg.baseMonstersPerFloor = 6;
                cfg.monstersPerFloorStep = 0.40;
                cfg.chestsPerFloor = 3;
                cfg.extraKeysPerFloor = 2;
                cfg.startingKeys = 1;
                cfg.monsterHpMult = 0.80;
                cfg.monsterAtkMult = 0.78;
                cfg.bossHpMult = 0.82;
                cfg.bossAtkMult = 0.80;
                cfg.epRewardMult = 1.25;
                cfg.baseXpToLevel = 26;
                cfg.rarityFloorBonus = 1.90;
            }
            else if (difficulty == "hard")
            {
                cfg.difficulty = "hard";
                cfg.emptyClueChance = 0.45;
                cfg.baseMonstersPerFloor = 8;
                cfg.monstersPerFloorStep = 0.65;
                cfg.chestsPerFloor = 2;
                cfg.extraKeysPerFloor = 1;
                cfg.startingKeys = 0;
                cfg.monsterHpMult = 1.25;
                cfg.monsterAtkMult = 1.22;
                cfg.bossHpMult = 1.30;
                cfg.bossAtkMult = 1.25;
                cfg.epRewardMult = 1.00;
            }
            else if (difficulty == "nightmare")
            {
                cfg.difficulty = "nightmare";
                cfg.emptyClueChance = 0.35;
                cfg.baseMonstersPerFloor = 9;
                cfg.monstersPerFloorStep = 0.75;
                cfg.chestsPerFloor = 2;
                cfg.extraKeysPerFloor = 1;
                cfg.startingKeys = 0;
                cfg.monsterHpMult = 1.50;
                cfg.monsterAtkMult = 1.45;
                cfg.bossHpMult = 1.60;
                cfg.bossAtkMult = 1.50;
                cfg.epRewardMult = 0.95;
            }

            return cfg;
        }

        private BalanceConfig LoadOrDefaultConfig()
        {
            var def = CreatePreset("normal");
            try
            {
                if (File.Exists(_configPath))
                {
                    string txt = File.ReadAllText(_configPath, Encoding.UTF8);
                    var loaded = _json.Deserialize<BalanceConfig>(txt);
                    if (loaded != null && loaded.version == 3 && loaded.maxFloors > 0)
                    {
                        if (loaded.roleStats == null) loaded.roleStats = def.roleStats;
                        foreach (var kv in def.roleStats)
                        {
                            if (!loaded.roleStats.ContainsKey(kv.Key))
                                loaded.roleStats[kv.Key] = kv.Value;
                        }
                        return loaded;
                    }
                }
            }
            catch { }
            return def;
        }

        private void BuildUi()
        {
            var header = new Panel { Dock = DockStyle.Top, Height = 64, BackColor = BgPanel, Padding = new Padding(16, 10, 16, 8) };
            var lblTitle = new Label
            {
                Text = "遗迹试炼 · 实时数值修改器 (V0.3 技能构筑版)",
                Font = new Font("Microsoft YaHei UI", 13.5f, FontStyle.Bold),
                ForeColor = Gold,
                AutoSize = true,
                Location = new Point(16, 8)
            };
            var lblSub = new Label
            {
                Text = "打开即自动联动网页游戏（localhost:5174），可调地图/怪/经验升级/6阶品质权重，或直接触发升级与宝箱测试",
                Font = new Font("Microsoft YaHei UI", 8.5f),
                ForeColor = TextMuted,
                AutoSize = true,
                Location = new Point(18, 36)
            };
            header.Controls.Add(lblTitle);
            header.Controls.Add(lblSub);
            Controls.Add(header);

            var footer = new Panel { Dock = DockStyle.Bottom, Height = 72, BackColor = BgPanel, Padding = new Padding(14, 8, 14, 8) };
            var btnApply = MakeButton("应用并实时同步到游戏 (保存 JSON)", Color.FromArgb(204, 150, 56), Color.FromArgb(24, 16, 8), 265, 34);
            btnApply.Location = new Point(14, 10);
            btnApply.Click += (s, e) => ApplyAndSave();

            var btnReset = MakeButton("还原标准默认值", Color.FromArgb(58, 46, 36), TextMain, 130, 34);
            btnReset.Location = new Point(290, 10);
            btnReset.Click += (s, e) =>
            {
                _config = CreatePreset("normal");
                PopulateControlsFromConfig(_config);
                ApplyAndSave("已还原标准试炼默认数值并同步！");
            };

            _lblStatus = new Label
            {
                Text = "🟢 实时同步服务运行中：http://127.0.0.1:5174",
                ForeColor = Color.FromArgb(130, 242, 173),
                Font = new Font("Microsoft YaHei UI", 8.5f),
                AutoSize = true,
                Location = new Point(16, 48)
            };

            footer.Controls.Add(btnApply);
            footer.Controls.Add(btnReset);
            footer.Controls.Add(_lblStatus);
            Controls.Add(footer);

            var tabs = new TabControl { Dock = DockStyle.Fill, Padding = new Point(12, 6) };
            tabs.TabPages.Add(BuildGlobalTab());
            tabs.TabPages.Add(BuildMonsterAndRarityTab());
            tabs.TabPages.Add(BuildRolesTab());
            tabs.TabPages.Add(BuildCheatTab());

            Controls.Add(tabs);
            tabs.BringToFront();
        }

        private TabPage BuildGlobalTab()
        {
            var page = new TabPage("全局与地图规则") { BackColor = BgDark, ForeColor = TextMain, AutoScroll = true, Padding = new Padding(14) };

            var presetRow = new Panel { Dock = DockStyle.Top, Height = 46, BackColor = BgPanel, Padding = new Padding(10, 8, 10, 8) };
            var lblPreset = new Label { Text = "难度预设模板：", AutoSize = true, Location = new Point(10, 13), ForeColor = Gold };
            _cboDifficulty = new ComboBox
            {
                DropDownStyle = ComboBoxStyle.DropDownList,
                Location = new Point(112, 10),
                Width = 190,
                BackColor = BgDark,
                ForeColor = TextMain
            };
            _cboDifficulty.Items.AddRange(new object[]
            {
                "easy - 轻松探索",
                "normal - 标准试炼",
                "hard - 遗迹挑战",
                "nightmare - 古神噩梦"
            });

            var btnLoadPreset = MakeButton("载入该难度参数", Color.FromArgb(68, 55, 42), Gold, 135, 28);
            btnLoadPreset.Location = new Point(314, 9);
            btnLoadPreset.Click += (s, e) =>
            {
                string diff = SelectedDifficultyId();
                PopulateControlsFromConfig(CreatePreset(diff));
                SetStatus("已载入 [" + diff + "] 难度预设参数，点击【应用并实时同步】生效。");
            };

            presetRow.Controls.Add(lblPreset);
            presetRow.Controls.Add(_cboDifficulty);
            presetRow.Controls.Add(btnLoadPreset);

            var grid = CreateParamTable();
            _numMaxFloors = AddRow(grid, "总层数（默认 10 层 / 20分钟一局）", 1, 100, 0, 1);
            _numSoloSize = AddRow(grid, "单人每层棋盘边长（默认 7 即 7×7）", 5, 11, 0, 1);
            _numCoopSize = AddRow(grid, "联机每层棋盘边长（默认 9 即 9×9）", 5, 12, 0, 1);
            _numBossDist = AddRow(grid, "Boss 距离入口最小安全半径（格）", 1, 6, 0, 1);
            _numCluePct = AddRow(grid, "空白地板显示最近怪物距离概率 (%)", 0, 100, 0, 5);
            _numBaseMonsters = AddRow(grid, "第 1 层基础普通小怪数量", 1, 25, 0, 1);
            _numMonsterStep = AddRow(grid, "每深入 1 层增加的小怪数量", 0, 3, 2, 0.1m);
            _numChests = AddRow(grid, "每层职业技能宝箱数量（需 1 钥匙开启）", 0, 10, 0, 1);
            _numExtraKeys = AddRow(grid, "每层额外散落钥匙数（Boss 必另掉 1 把）", 0, 8, 0, 1);
            _numStartKeys = AddRow(grid, "开局初始赠送钥匙数量", 0, 10, 0, 1);

            page.Controls.Add(grid);
            page.Controls.Add(presetRow);
            return page;
        }

        private TabPage BuildMonsterAndRarityTab()
        {
            var page = new TabPage("怪物、升级与品质掉率") { BackColor = BgDark, ForeColor = TextMain, AutoScroll = true, Padding = new Padding(14) };
            var grid = CreateParamTable();

            _numMonsterInterval = AddRow(grid, "普通小怪攻击间隔回合数（默认 1 = 每回合攻击）", 1, 5, 0, 1);
            _numBossInterval = AddRow(grid, "每层 Boss 攻击间隔回合数（默认 2）", 1, 5, 0, 1);
            _numMonsterHpMult = AddRow(grid, "普通小怪血量倍率（1.0 为标准）", 0.2m, 5.0m, 2, 0.05m);
            _numMonsterAtkMult = AddRow(grid, "普通小怪攻击倍率（1.0 为标准）", 0.2m, 5.0m, 2, 0.05m);
            _numBossHpMult = AddRow(grid, "Boss 血量倍率（1.0 为标准）", 0.2m, 5.0m, 2, 0.05m);
            _numBossAtkMult = AddRow(grid, "Boss 攻击倍率（1.0 为标准）", 0.2m, 5.0m, 2, 0.05m);
            _numEpMult = AddRow(grid, "探索经验获取倍率", 0.2m, 5.0m, 2, 0.1m);
            _numBaseXp = AddRow(grid, "1→2 级升级所需基础探索经验", 10, 200, 0, 2);
            _numXpStep = AddRow(grid, "每升 1 级额外增加的经验门槛", 0, 100, 0, 2);
            _numRarityLvBonus = AddRow(grid, "每升 1 级增加的高品质掉率权重（越大越容易出紫/黄/红）", 0, 10, 2, 0.15m);
            _numRarityFloorBonus = AddRow(grid, "每深入 1 层增加的高品质掉率权重", 0, 10, 2, 0.15m);

            page.Controls.Add(grid);
            return page;
        }

        private TabPage BuildRolesTab()
        {
            var page = new TabPage("三职业初始属性") { BackColor = BgDark, ForeColor = TextMain, AutoScroll = true, Padding = new Padding(14) };

            var table = new TableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                ColumnCount = 5,
                BackColor = BgPanel,
                Padding = new Padding(10),
                CellBorderStyle = TableLayoutPanelCellBorderStyle.Single
            };
            table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 36));
            table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 16));
            table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 16));
            table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 16));
            table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 16));

            string[] headers = { "职业", "基础血量", "基础攻击", "基础护甲", "基础魔力" };
            for (int c = 0; c < headers.Length; c++)
            {
                table.Controls.Add(new Label
                {
                    Text = headers[c],
                    ForeColor = Gold,
                    Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold),
                    Dock = DockStyle.Fill,
                    TextAlign = ContentAlignment.MiddleCenter,
                    Height = 32
                }, c, 0);
            }

            for (int i = 0; i < RoleMeta.Length; i++)
            {
                string id = RoleMeta[i][0];
                string name = RoleMeta[i][1];
                int rowIdx = i + 1;

                table.Controls.Add(new Label
                {
                    Text = name,
                    ForeColor = TextMain,
                    Dock = DockStyle.Fill,
                    TextAlign = ContentAlignment.MiddleLeft,
                    Padding = new Padding(6, 0, 0, 0),
                    Height = 38
                }, 0, rowIdx);

                var nHp = MakeNumeric(10, 500, 0, 2);
                var nAtk = MakeNumeric(1, 100, 0, 1);
                var nDef = MakeNumeric(0, 50, 0, 1);
                var nMp = MakeNumeric(2, 50, 0, 1);

                table.Controls.Add(nHp, 1, rowIdx);
                table.Controls.Add(nAtk, 2, rowIdx);
                table.Controls.Add(nDef, 3, rowIdx);
                table.Controls.Add(nMp, 4, rowIdx);

                _roleControls[id] = new[] { nHp, nAtk, nDef, nMp };
            }

            page.Controls.Add(table);
            return page;
        }

        private TabPage BuildCheatTab()
        {
            var page = new TabPage("实时战局修改器 (测试用)") { BackColor = BgDark, ForeColor = TextMain, AutoScroll = true, Padding = new Padding(16) };

            var tip = new Label
            {
                Text = "在浏览器打开游戏进入一局后，点击下方按钮 1 秒内生效（快速测试升级三选一、每5级全技能、满槽替换与各层 Boss）：",
                Dock = DockStyle.Top,
                Height = 38,
                ForeColor = Gold
            };

            var flow = new FlowLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                WrapContents = true,
                Padding = new Padding(0, 8, 0, 8)
            };

            AddCheatBtn(flow, "⬆️ 立即升 1 级 (弹出三选一)", Color.FromArgb(182, 126, 28), "force_level_up", 1);
            AddCheatBtn(flow, "🎁 立即开 1 个职业技能宝箱", Color.FromArgb(132, 68, 178), "grant_skill_chest", 1);
            AddCheatBtn(flow, "❤️ 回满血蓝 (+20护盾)", Color.FromArgb(46, 125, 86), "full_restore", 1);
            AddCheatBtn(flow, "🔑 神庙钥匙 +5", Color.FromArgb(160, 114, 34), "add_keys", 5);
            AddCheatBtn(flow, "✨ 探索经验 +120", Color.FromArgb(94, 112, 42), "add_ep", 120);
            AddCheatBtn(flow, "⚔️ 当前攻击 +5", Color.FromArgb(156, 56, 52), "add_atk", 5);
            AddCheatBtn(flow, "🛡️ 当前护甲 +3", Color.FromArgb(52, 98, 145), "add_def", 3);
            AddCheatBtn(flow, "👁️ 全图透视翻开全部石板", Color.FromArgb(44, 114, 128), "reveal_all", 1);
            AddCheatBtn(flow, "💥 秒杀本层全部怪物", Color.FromArgb(172, 42, 42), "kill_all_monsters", 1);

            var jumpPanel = new Panel { Dock = DockStyle.Top, Height = 54, BackColor = BgPanel, Padding = new Padding(12, 12, 12, 8) };
            var lblJump = new Label { Text = "快速传送到指定层测试 Boss 与高层掉率：", AutoSize = true, Location = new Point(12, 16), ForeColor = TextMain };
            _numJumpFloor = MakeNumeric(1, 100, 0, 1);
            _numJumpFloor.Value = 10;
            _numJumpFloor.Location = new Point(270, 13);
            _numJumpFloor.Width = 72;
            var btnJump = MakeButton("立即传送", Color.FromArgb(204, 150, 56), Color.FromArgb(24, 16, 8), 110, 30);
            btnJump.Location = new Point(356, 11);
            btnJump.Click += (s, e) => SendCheat("jump_floor", (int)_numJumpFloor.Value);

            jumpPanel.Controls.Add(lblJump);
            jumpPanel.Controls.Add(_numJumpFloor);
            jumpPanel.Controls.Add(btnJump);

            page.Controls.Add(jumpPanel);
            page.Controls.Add(flow);
            page.Controls.Add(tip);
            return page;
        }

        private void AddCheatBtn(FlowLayoutPanel flow, string label, Color bg, string action, int val)
        {
            var btn = MakeButton(label, bg, Color.White, 224, 38);
            btn.Margin = new Padding(0, 0, 12, 10);
            btn.Click += (s, e) => SendCheat(action, val);
            flow.Controls.Add(btn);
        }

        private TableLayoutPanel CreateParamTable()
        {
            var grid = new TableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                ColumnCount = 2,
                Padding = new Padding(6, 10, 6, 10),
                BackColor = BgDark
            };
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 74));
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 26));
            return grid;
        }

        private NumericUpDown AddRow(TableLayoutPanel grid, string label, decimal min, decimal max, int decimals, decimal inc)
        {
            int row = grid.RowCount++;
            grid.RowStyles.Add(new RowStyle(SizeType.Absolute, 34));
            var lbl = new Label
            {
                Text = label,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                ForeColor = TextMain
            };
            var num = MakeNumeric(min, max, decimals, inc);
            num.Dock = DockStyle.Fill;
            num.Margin = new Padding(4, 4, 4, 4);
            grid.Controls.Add(lbl, 0, row);
            grid.Controls.Add(num, 1, row);
            return num;
        }

        private NumericUpDown MakeNumeric(decimal min, decimal max, int decimals, decimal inc)
        {
            return new NumericUpDown
            {
                Minimum = min,
                Maximum = max,
                DecimalPlaces = decimals,
                Increment = inc,
                BackColor = BgPanel,
                ForeColor = Gold,
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold)
            };
        }

        private Button MakeButton(string text, Color bg, Color fg, int w, int h)
        {
            var btn = new Button
            {
                Text = text,
                BackColor = bg,
                ForeColor = fg,
                FlatStyle = FlatStyle.Flat,
                Size = new Size(w, h),
                Font = new Font("Microsoft YaHei UI", 9.2f, FontStyle.Bold),
                Cursor = Cursors.Hand
            };
            btn.FlatAppearance.BorderSize = 0;
            return btn;
        }

        private string SelectedDifficultyId()
        {
            string raw = _cboDifficulty.SelectedItem != null ? _cboDifficulty.SelectedItem.ToString() : "normal";
            if (raw.StartsWith("easy")) return "easy";
            if (raw.StartsWith("hard")) return "hard";
            if (raw.StartsWith("nightmare")) return "nightmare";
            return "normal";
        }

        private static decimal ClampNum(NumericUpDown n, decimal val)
        {
            if (val < n.Minimum) return n.Minimum;
            if (val > n.Maximum) return n.Maximum;
            return val;
        }

        private void PopulateControlsFromConfig(BalanceConfig cfg)
        {
            if (cfg.difficulty == "easy") _cboDifficulty.SelectedIndex = 0;
            else if (cfg.difficulty == "hard") _cboDifficulty.SelectedIndex = 2;
            else if (cfg.difficulty == "nightmare") _cboDifficulty.SelectedIndex = 3;
            else _cboDifficulty.SelectedIndex = 1;

            _numMaxFloors.Value = ClampNum(_numMaxFloors, cfg.maxFloors);
            _numSoloSize.Value = ClampNum(_numSoloSize, cfg.soloBoardSize);
            _numCoopSize.Value = ClampNum(_numCoopSize, cfg.coopBoardSize);
            _numBossDist.Value = ClampNum(_numBossDist, cfg.bossMinDistance);
            _numCluePct.Value = ClampNum(_numCluePct, (decimal)Math.Round(cfg.emptyClueChance * 100.0));
            _numBaseMonsters.Value = ClampNum(_numBaseMonsters, cfg.baseMonstersPerFloor);
            _numMonsterStep.Value = ClampNum(_numMonsterStep, (decimal)cfg.monstersPerFloorStep);
            _numChests.Value = ClampNum(_numChests, cfg.chestsPerFloor);
            _numExtraKeys.Value = ClampNum(_numExtraKeys, cfg.extraKeysPerFloor);
            _numStartKeys.Value = ClampNum(_numStartKeys, cfg.startingKeys);

            _numMonsterInterval.Value = ClampNum(_numMonsterInterval, cfg.monsterAttackInterval);
            _numBossInterval.Value = ClampNum(_numBossInterval, cfg.bossAttackInterval);
            _numMonsterHpMult.Value = ClampNum(_numMonsterHpMult, (decimal)cfg.monsterHpMult);
            _numMonsterAtkMult.Value = ClampNum(_numMonsterAtkMult, (decimal)cfg.monsterAtkMult);
            _numBossHpMult.Value = ClampNum(_numBossHpMult, (decimal)cfg.bossHpMult);
            _numBossAtkMult.Value = ClampNum(_numBossAtkMult, (decimal)cfg.bossAtkMult);
            _numEpMult.Value = ClampNum(_numEpMult, (decimal)cfg.epRewardMult);
            _numBaseXp.Value = ClampNum(_numBaseXp, cfg.baseXpToLevel);
            _numXpStep.Value = ClampNum(_numXpStep, cfg.xpStepPerLevel);
            _numRarityLvBonus.Value = ClampNum(_numRarityLvBonus, (decimal)cfg.rarityLevelBonus);
            _numRarityFloorBonus.Value = ClampNum(_numRarityFloorBonus, (decimal)cfg.rarityFloorBonus);

            foreach (var kv in _roleControls)
            {
                RoleStatOverride st;
                if (cfg.roleStats != null && cfg.roleStats.TryGetValue(kv.Key, out st))
                {
                    kv.Value[0].Value = ClampNum(kv.Value[0], st.baseHp);
                    kv.Value[1].Value = ClampNum(kv.Value[1], st.baseAtk);
                    kv.Value[2].Value = ClampNum(kv.Value[2], st.baseDef);
                    kv.Value[3].Value = ClampNum(kv.Value[3], st.baseMaxMp);
                }
            }
        }

        private BalanceConfig ReadConfigFromControls()
        {
            var roles = new Dictionary<string, RoleStatOverride>();
            foreach (var kv in _roleControls)
            {
                roles[kv.Key] = new RoleStatOverride
                {
                    baseHp = (int)kv.Value[0].Value,
                    baseAtk = (int)kv.Value[1].Value,
                    baseDef = (int)kv.Value[2].Value,
                    baseMaxMp = (int)kv.Value[3].Value
                };
            }

            return new BalanceConfig
            {
                version = 3,
                difficulty = SelectedDifficultyId(),
                maxFloors = (int)_numMaxFloors.Value,
                soloBoardSize = (int)_numSoloSize.Value,
                coopBoardSize = (int)_numCoopSize.Value,
                bossMinDistance = (int)_numBossDist.Value,
                emptyClueChance = Math.Round((double)_numCluePct.Value / 100.0, 2),
                baseMonstersPerFloor = (int)_numBaseMonsters.Value,
                monstersPerFloorStep = Math.Round((double)_numMonsterStep.Value, 2),
                chestsPerFloor = (int)_numChests.Value,
                extraKeysPerFloor = (int)_numExtraKeys.Value,
                startingKeys = (int)_numStartKeys.Value,
                monsterAttackInterval = (int)_numMonsterInterval.Value,
                bossAttackInterval = (int)_numBossInterval.Value,
                monsterHpMult = Math.Round((double)_numMonsterHpMult.Value, 2),
                monsterAtkMult = Math.Round((double)_numMonsterAtkMult.Value, 2),
                bossHpMult = Math.Round((double)_numBossHpMult.Value, 2),
                bossAtkMult = Math.Round((double)_numBossAtkMult.Value, 2),
                epRewardMult = Math.Round((double)_numEpMult.Value, 2),
                baseXpToLevel = (int)_numBaseXp.Value,
                xpStepPerLevel = (int)_numXpStep.Value,
                rarityLevelBonus = Math.Round((double)_numRarityLvBonus.Value, 2),
                rarityFloorBonus = Math.Round((double)_numRarityFloorBonus.Value, 2),
                roleStats = roles
            };
        }

        private void ApplyAndSave(string customMsg = null)
        {
            lock (_syncLock)
            {
                _config = ReadConfigFromControls();
                _revision++;
            }

            try
            {
                string dir = Path.GetDirectoryName(_configPath);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
                {
                    Directory.CreateDirectory(dir);
                }
                string json = _json.Serialize(_config);
                File.WriteAllText(_configPath, json, Encoding.UTF8);
                SetStatus(customMsg ?? ("✅ 已保存至 balance-config.json 并实时同步到游戏（" + DateTime.Now.ToString("HH:mm:ss", CultureInfo.InvariantCulture) + "）"));
            }
            catch (Exception ex)
            {
                SetStatus("⚠️ 内存已同步到游戏，但写文件失败：" + ex.Message);
            }
        }

        private void SendCheat(string action, int value)
        {
            lock (_syncLock)
            {
                _cheatSeq++;
                _latestCheat = new LiveCheatCommand
                {
                    id = _cheatSeq,
                    action = action,
                    value = value
                };
            }
            SetStatus("⚡ 已发送实时战局指令 [" + action + "]（约 1 秒内在游戏生效）");
        }

        private void SetStatus(string msg)
        {
            if (InvokeRequired)
            {
                BeginInvoke(new Action<string>(SetStatus), msg);
                return;
            }
            _lblStatus.Text = msg;
        }

        private void StartHttpBridge()
        {
            try
            {
                _listener = new HttpListener();
                _listener.Prefixes.Add("http://127.0.0.1:5174/");
                _listener.Start();

                _serverThread = new Thread(ServerLoop) { IsBackground = true };
                _serverThread.Start();
            }
            catch (Exception ex)
            {
                SetStatus("⚠️ 本地同步端口 5174 启动失败（可能已多开）：" + ex.Message);
            }
        }

        private void ServerLoop()
        {
            while (_running && _listener != null && _listener.IsListening)
            {
                try
                {
                    var ctx = _listener.GetContext();
                    var res = ctx.Response;
                    res.Headers.Add("Access-Control-Allow-Origin", "*");
                    res.Headers.Add("Access-Control-Allow-Methods", "GET, OPTIONS");
                    res.Headers.Add("Access-Control-Allow-Headers", "Content-Type");

                    if (ctx.Request.HttpMethod == "OPTIONS")
                    {
                        res.StatusCode = 204;
                        res.Close();
                        continue;
                    }

                    TunerSyncPayload payload;
                    lock (_syncLock)
                    {
                        payload = new TunerSyncPayload
                        {
                            revision = _revision,
                            config = _config,
                            cheat = _latestCheat
                        };
                    }

                    byte[] buf = Encoding.UTF8.GetBytes(_json.Serialize(payload));
                    res.ContentType = "application/json; charset=utf-8";
                    res.ContentLength64 = buf.Length;
                    res.OutputStream.Write(buf, 0, buf.Length);
                    res.Close();
                }
                catch
                {
                    if (!_running) break;
                }
            }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            _running = false;
            try { if (_listener != null) _listener.Stop(); } catch { }
            base.OnFormClosing(e);
        }
    }

    static class Program
    {
        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new TunerForm());
        }
    }
}

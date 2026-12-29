using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Game2Tuner
{
    public class PlayerCfg
    {
        public double baseAtk = 10;
        public double baseDef = 0;
        public double agility = 10;
        public double maxHp = 100;
        public double maxSanity = 100;
        public double maxFood = 100;
        public double maxWater = 100;
        public double sanityDrainPerMin = 5;
        public double foodDrainPerMin = 5;
        public double waterDrainPerMin = 5;
        public double safeHpRegenPerMin = 5;
        public double sleepSanityRegenPerMin = 15;
        public double sleepHpRegenMult = 2;
        public double unarmoredPoisonDps = 5;
        public double unarmoredPoisonSec = 5;
        public double safeHouseMaxDurability = 100;
        public double safeHouseDrainPerMin = 1;
        public double repairDoorDurability = 10;
    }

    public class ZombieCfg
    {
        public double hp = 20;
        public double atk = 10;
        public double def = 5;
        public double agility = 5;
        public double attackIntervalSec = 1.15;
        public double viewRadiusTiles = 5;
        public double spawnMinDistTiles = 10;
        public double hearingRadiusTiles = 3;
        public double dayAggroTiles = 10;
        public double nightAggroMult = 2;
        public double daySpawnIntervalSec = 3.75;
        public double nightSpawnRateMult = 2;
        public int maxAlive = 100;
        public double despawnDistTiles = 50;
        public double despawnDelaySec = 1.0;
        public double dayDurationSec = 600;
        public double nightDurationSec = 600;
        public double timeScale = 1.0;
    }

    public class ArmorCfg
    {
        public double whiteDef = 10;
        public int whiteMaxDurability = 10;
        public double dropChancePct = 2.5;
        public double dropMinDurPct = 20;
        public double dropMaxDurPct = 50;
        public double synthBonusMult = 1.25;
    }

    public class WeaponCfg
    {
        public double knifeAtk = 2;
        public int knifeMaxDurability = 20;
        public double knifeRangeTiles = 1.55;
        public double knifeCooldownSec = 0.42;
        public double axeAtk = 1;
        public int axeMaxDurability = 20;
        public double pickaxeAtk = 1;
        public int pickaxeMaxDurability = 20;
        public double hammerAtk = 1;
        public int hammerMaxDurability = 20;
        public int hammerRepairDurCost = 2;
        public int ironHammerReinforceDurCost = 5;
        public double dropChancePct = 2;
        public double dropMinDurPct = 20;
        public double dropMaxDurPct = 50;
        public double synthBonusMult = 1.25;
    }

    public class MaterialCfg
    {
        public double woodDropPct = 10;
        public double stoneDropPct = 10;
        public double ironDropPct = 0.5;
        public int maxStack = 20;
        public int repairDoorWoodCost = 10;
        public int repairDoorStoneCost = 10;
        public int reinforceDoorIronCost = 20;
        public int reinforcedRepairExtraIronCost = 5;
        public int treeChopHits = 3;
        public int treeWoodYield = 10;
        public int rockMineHits = 5;
        public int rockStoneYield = 10;
        public int carBreakHits = 8;
        public int carIronYield = 3;
        public double kitchenLootPct = 10;
        public double livingLootPct = 10;
        public double bedroomGearPct = 10;
        public double bedroomHammerPct = 1;
        public double extraFoodWaterRoomPct = 20;
    }

    public class FoodCfg
    {
        public double riceDropPct = 10;
        public double flourDropPct = 10;
        public double riceRestore = 2;
        public double flourRestore = 2;
        public int maxStack = 20;
    }

    public class WaterCfg
    {
        public double waterDropPct = 5;
        public double waterRestore = 5;
        public int maxStack = 20;
    }

    public class MedicineCfg
    {
        public double bandageDropPct = 0;
        public double antidoteDropPct = 0;
        public double bandageHealHp = 25;
        public double antidoteHealHp = 10;
        public double antidoteRestoreSanity = 10;
        public int maxStack = 20;
    }

    public class Game2Config
    {
        public int version = 1;
        public PlayerCfg player = new PlayerCfg();
        public ZombieCfg zombie = new ZombieCfg();
        public ArmorCfg armor = new ArmorCfg();
        public WeaponCfg weapon = new WeaponCfg();
        public MaterialCfg material = new MaterialCfg();
        public FoodCfg food = new FoodCfg();
        public WaterCfg water = new WaterCfg();
        public MedicineCfg medicine = new MedicineCfg();
    }

    public class LiveCheat
    {
        public int id;
        public string action;
        public int value;
    }

    public class SyncPayload
    {
        public int revision;
        public Game2Config config;
        public LiveCheat cheat;
    }

    public class Game2TunerForm : Form
    {
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly string _configPath;
        private readonly Dictionary<string, NumericUpDown> _fields = new Dictionary<string, NumericUpDown>();
        private readonly object _lock = new object();
        private Game2Config _cfg;
        private LiveCheat _lastCheat;
        private int _revision = 1;
        private int _cheatId = 0;
        private HttpListener _listener;
        private Label _lblStatus;
        private Label _lblDropSum;

        private static readonly Color BgDark = Color.FromArgb(16, 21, 18);
        private static readonly Color BgPanel = Color.FromArgb(24, 31, 27);
        private static readonly Color Accent = Color.FromArgb(234, 179, 8);
        private static readonly Color TextMain = Color.FromArgb(232, 238, 234);

        public Game2TunerForm()
        {
            _configPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "public", "game2-config.json");
            _cfg = LoadOrDefault();

            Text = "末日孤村 (Game2) · 八大类数值与掉率修改器";
            Size = new Size(840, 680);
            MinimumSize = new Size(780, 620);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = BgDark;
            ForeColor = TextMain;
            Font = new Font("Microsoft YaHei UI", 9.5f);

            BuildUi();
            PopulateAll();
            StartBridge();
        }

        private Game2Config LoadOrDefault()
        {
            try
            {
                if (File.Exists(_configPath))
                {
                    var txt = File.ReadAllText(_configPath, Encoding.UTF8);
                    var loaded = _json.Deserialize<Game2Config>(txt);
                    if (loaded != null && loaded.version == 1)
                    {
                        if (loaded.player == null) loaded.player = new PlayerCfg();
                        if (loaded.zombie == null) loaded.zombie = new ZombieCfg();
                        if (loaded.armor == null) loaded.armor = new ArmorCfg();
                        if (loaded.weapon == null) loaded.weapon = new WeaponCfg();
                        if (loaded.material == null) loaded.material = new MaterialCfg();
                        if (loaded.food == null) loaded.food = new FoodCfg();
                        if (loaded.water == null) loaded.water = new WaterCfg();
                        if (loaded.medicine == null) loaded.medicine = new MedicineCfg();
                        return loaded;
                    }
                }
            }
            catch { }
            return new Game2Config();
        }

        private void BuildUi()
        {
            var top = new Panel { Dock = DockStyle.Top, Height = 54, BackColor = BgPanel, Padding = new Padding(12, 8, 12, 8) };
            var lblTitle = new Label
            {
                Text = "☣️ 末日孤村 · 八大类数值修改器（实时热同步端口 5176）",
                Font = new Font("Microsoft YaHei UI", 11.5f, FontStyle.Bold),
                ForeColor = Accent,
                AutoSize = true,
                Location = new Point(12, 8)
            };
            _lblDropSum = new Label
            {
                Text = "总掉率统计：计算中...",
                ForeColor = Color.FromArgb(134, 239, 172),
                AutoSize = true,
                Location = new Point(14, 32)
            };
            top.Controls.Add(lblTitle);
            top.Controls.Add(_lblDropSum);
            Controls.Add(top);

            var tabs = new TabControl { Dock = DockStyle.Fill };
            tabs.TabPages.Add(MakeGridTab("1. 玩家属性", new[]
            {
                Tuple.Create("p.baseAtk", "初始攻击力", 0m, 500m, 1m, 0),
                Tuple.Create("p.baseDef", "裸装基础防御(穿白装+10)", 0m, 500m, 1m, 0),
                Tuple.Create("p.agility", "初始敏捷(移速)", 1m, 50m, 1m, 1),
                Tuple.Create("p.maxHp", "生命上限", 10m, 9999m, 10m, 0),
                Tuple.Create("p.maxSanity", "精神上限", 10m, 9999m, 10m, 0),
                Tuple.Create("p.maxFood", "食物上限", 10m, 9999m, 10m, 0),
                Tuple.Create("p.maxWater", "水分上限", 10m, 9999m, 10m, 0),
                Tuple.Create("p.sanityDrainPerMin", "精神消耗(/分钟)", 0m, 100m, 1m, 1),
                Tuple.Create("p.foodDrainPerMin", "食物消耗(/分钟)", 0m, 100m, 1m, 1),
                Tuple.Create("p.waterDrainPerMin", "水分消耗(/分钟)", 0m, 100m, 1m, 1),
                Tuple.Create("p.safeHpRegenPerMin", "安全区回血(/分钟)", 0m, 200m, 1m, 1),
                Tuple.Create("p.sleepSanityRegenPerMin", "睡觉回精神(/分钟)", 0m, 200m, 1m, 1),
                Tuple.Create("p.sleepHpRegenMult", "睡觉回血倍率", 1m, 10m, 0.5m, 1),
                Tuple.Create("p.unarmoredPoisonDps", "裸装中毒秒伤", 0m, 100m, 1m, 1),
                Tuple.Create("p.unarmoredPoisonSec", "裸装中毒秒数", 0m, 60m, 1m, 1),
                Tuple.Create("p.safeHouseMaxDurability", "安全屋房门满耐久", 10m, 9999m, 10m, 0),
                Tuple.Create("p.safeHouseDrainPerMin", "屋内房门损耗(/分)", 0m, 50m, 1m, 1),
                Tuple.Create("p.repairDoorDurability", "每次修门恢复耐久", 1m, 500m, 5m, 0),
            }));

            tabs.TabPages.Add(MakeGridTab("2. 丧尸属性", new[]
            {
                Tuple.Create("z.hp", "丧尸生命值", 1m, 9999m, 5m, 0),
                Tuple.Create("z.atk", "丧尸攻击力", 0m, 500m, 1m, 0),
                Tuple.Create("z.def", "丧尸防御力", 0m, 500m, 1m, 0),
                Tuple.Create("z.agility", "丧尸敏捷(移速)", 1m, 50m, 0.5m, 1),
                Tuple.Create("z.attackIntervalSec", "丧尸攻击间隔(秒)", 0.2m, 10m, 0.1m, 2),
                Tuple.Create("z.viewRadiusTiles", "玩家视野参考半径(格)", 2m, 20m, 1m, 1),
                Tuple.Create("z.spawnMinDistTiles", "丧尸最小刷新距离(格)", 5m, 30m, 1m, 1),
                Tuple.Create("z.hearingRadiusTiles", "丧尸无视障碍听力半径(格)", 0m, 15m, 0.5m, 1),
                Tuple.Create("z.dayAggroTiles", "白天索敌范围(格)", 2m, 40m, 1m, 1),
                Tuple.Create("z.nightAggroMult", "夜晚索敌倍率", 1m, 5m, 0.5m, 1),
                Tuple.Create("z.daySpawnIntervalSec", "白天刷新间隔(秒)", 0.5m, 120m, 0.25m, 2),
                Tuple.Create("z.nightSpawnRateMult", "夜晚刷新频率倍率", 1m, 10m, 0.5m, 1),
                Tuple.Create("z.maxAlive", "单人最大丧尸数(联机2倍)", 1m, 500m, 10m, 0),
                Tuple.Create("z.despawnDistTiles", "远离玩家消失距离(格)", 15m, 120m, 5m, 0),
                Tuple.Create("z.despawnDelaySec", "超距自动消失延迟(秒)", 0.1m, 30m, 0.5m, 1),
                Tuple.Create("z.dayDurationSec", "白天时长(秒,默认600)", 10m, 3600m, 30m, 0),
                Tuple.Create("z.nightDurationSec", "夜晚时长(秒,默认600)", 10m, 3600m, 30m, 0),
                Tuple.Create("z.timeScale", "时间流速倍率(调试用)", 0.1m, 60m, 0.5m, 1),
            }));

            tabs.TabPages.Add(MakeGridTab("3. 装备属性", new[]
            {
                Tuple.Create("a.whiteDef", "白色胸甲防御力", 0m, 200m, 1m, 0),
                Tuple.Create("a.whiteMaxDurability", "白色胸甲满耐久", 1m, 500m, 1m, 0),
                Tuple.Create("a.dropChancePct", "丧尸掉落装备概率(%)", 0m, 100m, 1m, 1),
                Tuple.Create("a.dropMinDurPct", "掉落最低耐久(%)", 1m, 100m, 5m, 0),
                Tuple.Create("a.dropMaxDurPct", "掉落最高耐久(%)", 1m, 100m, 5m, 0),
                Tuple.Create("a.synthBonusMult", "同款合成耐久倍率", 1m, 3m, 0.05m, 2),
            }));

            tabs.TabPages.Add(MakeGridTab("4. 武器属性", new[]
            {
                Tuple.Create("w.knifeAtk", "小刀增加攻击力", 0m, 200m, 1m, 0),
                Tuple.Create("w.knifeMaxDurability", "小刀满耐久", 1m, 500m, 1m, 0),
                Tuple.Create("w.knifeRangeTiles", "近战攻击距离(格)", 0.8m, 6m, 0.1m, 2),
                Tuple.Create("w.knifeCooldownSec", "攻击冷却(秒)", 0.1m, 5m, 0.05m, 2),
                Tuple.Create("w.axeAtk", "木斧攻击力", 0m, 200m, 1m, 0),
                Tuple.Create("w.axeMaxDurability", "木斧满耐久", 1m, 500m, 1m, 0),
                Tuple.Create("w.pickaxeAtk", "木镐攻击力", 0m, 200m, 1m, 0),
                Tuple.Create("w.pickaxeMaxDurability", "木镐满耐久", 1m, 500m, 1m, 0),
                Tuple.Create("w.hammerAtk", "木锤攻击力(石2×/铁3×)", 0m, 200m, 1m, 0),
                Tuple.Create("w.hammerMaxDurability", "木锤满耐久(石2×/铁3×)", 1m, 500m, 1m, 0),
                Tuple.Create("w.hammerRepairDurCost", "修门消耗锤子耐久", 1m, 20m, 1m, 0),
                Tuple.Create("w.ironHammerReinforceDurCost", "加固大门消耗铁锤耐久", 1m, 60m, 1m, 0),
                Tuple.Create("w.dropChancePct", "丧尸掉落小刀概率(%)", 0m, 100m, 1m, 1),
                Tuple.Create("w.dropMinDurPct", "掉落最低耐久(%)", 1m, 100m, 5m, 0),
                Tuple.Create("w.dropMaxDurPct", "掉落最高耐久(%)", 1m, 100m, 5m, 0),
                Tuple.Create("w.synthBonusMult", "同款合成耐久倍率", 1m, 3m, 0.05m, 2),
            }));

            tabs.TabPages.Add(MakeGridTab("5. 材料", new[]
            {
                Tuple.Create("m.woodDropPct", "丧尸掉落木材(%)", 0m, 100m, 1m, 1),
                Tuple.Create("m.stoneDropPct", "丧尸掉落石头(%)", 0m, 100m, 1m, 1),
                Tuple.Create("m.ironDropPct", "丧尸掉落铁材(%)", 0m, 100m, 0.5m, 1),
                Tuple.Create("m.maxStack", "单格最大堆叠数", 1m, 999m, 5m, 0),
                Tuple.Create("m.repairDoorWoodCost", "修门消耗木材数", 0m, 200m, 1m, 0),
                Tuple.Create("m.repairDoorStoneCost", "修门消耗石头数", 0m, 200m, 1m, 0),
                Tuple.Create("m.reinforceDoorIronCost", "加固大门消耗铁材数", 1m, 200m, 1m, 0),
                Tuple.Create("m.reinforcedRepairExtraIronCost", "修加固门额外消耗铁数", 0m, 100m, 1m, 0),
                Tuple.Create("m.treeChopHits", "砍倒一棵树所需次数", 1m, 20m, 1m, 0),
                Tuple.Create("m.treeWoodYield", "每棵树掉落木材数", 1m, 100m, 1m, 0),
                Tuple.Create("m.rockMineHits", "挖碎石头所需次数", 1m, 20m, 1m, 0),
                Tuple.Create("m.rockStoneYield", "每个石头掉落石头数", 1m, 100m, 1m, 0),
                Tuple.Create("m.carBreakHits", "拆毁废车所需锤击次数", 1m, 40m, 1m, 0),
                Tuple.Create("m.carIronYield", "每辆废车掉落铁材数", 1m, 50m, 1m, 0),
                Tuple.Create("m.kitchenLootPct", "民房厨房每日刷新(%)", 0m, 100m, 1m, 1),
                Tuple.Create("m.livingLootPct", "民房客厅每日刷新(%)", 0m, 100m, 1m, 1),
                Tuple.Create("m.bedroomGearPct", "民房卧室总刷新(%含木锤)", 0m, 100m, 1m, 1),
                Tuple.Create("m.bedroomHammerPct", "民房卧室木锤刷新(%)", 0m, 100m, 0.5m, 1),
                Tuple.Create("m.extraFoodWaterRoomPct", "非阳台房间额外水食(%)", 0m, 100m, 1m, 1),
            }));

            tabs.TabPages.Add(MakeGridTab("6. 食物", new[]
            {
                Tuple.Create("f.riceDropPct", "生米掉落概率(%)", 0m, 100m, 1m, 1),
                Tuple.Create("f.flourDropPct", "面粉掉落概率(%)", 0m, 100m, 1m, 1),
                Tuple.Create("f.riceRestore", "生米回复食物值", 1m, 100m, 1m, 1),
                Tuple.Create("f.flourRestore", "面粉回复食物值", 1m, 100m, 1m, 1),
                Tuple.Create("f.maxStack", "单格最大堆叠数", 1m, 999m, 5m, 0),
            }));

            tabs.TabPages.Add(MakeGridTab("7. 水", new[]
            {
                Tuple.Create("wa.waterDropPct", "饮用水掉落概率(%)", 0m, 100m, 1m, 1),
                Tuple.Create("wa.waterRestore", "每瓶回复水分值", 1m, 100m, 1m, 1),
                Tuple.Create("wa.maxStack", "单格最大堆叠数", 1m, 999m, 5m, 0),
            }));

            tabs.TabPages.Add(MakeGridTab("8. 药品", new[]
            {
                Tuple.Create("med.bandageDropPct", "急救绷带掉落概率(%)", 0m, 100m, 1m, 1),
                Tuple.Create("med.antidoteDropPct", "解毒血清掉落概率(%)", 0m, 100m, 1m, 1),
                Tuple.Create("med.bandageHealHp", "绷带回复生命值", 1m, 500m, 5m, 0),
                Tuple.Create("med.antidoteHealHp", "解毒血清回复生命", 0m, 500m, 5m, 0),
                Tuple.Create("med.antidoteRestoreSanity", "解毒血清回复精神", 0m, 500m, 5m, 0),
                Tuple.Create("med.maxStack", "单格最大堆叠数", 1m, 999m, 5m, 0),
            }));

            Controls.Add(tabs);
            tabs.BringToFront();

            // Bottom Action & Live Cheat Panel
            var bottom = new Panel { Dock = DockStyle.Bottom, Height = 134, BackColor = BgPanel, Padding = new Padding(10) };
            var btnApply = MakeBtn("💾 保存并实时同步到游戏", Accent, Color.Black, 10, 8, 195);
            btnApply.Click += (s, e) => SaveAndSync();
            var btnReset = MakeBtn("🔄 恢复默认初始数值", Color.FromArgb(55, 65, 60), TextMain, 215, 8, 160);
            btnReset.Click += (s, e) => { _cfg = new Game2Config(); PopulateAll(); SaveAndSync(); };

            _lblStatus = new Label
            {
                Text = "就绪：修改任意参数后点击「保存并实时同步」立即生效。",
                ForeColor = Color.FromArgb(148, 163, 184),
                Location = new Point(386, 14),
                AutoSize = true
            };

            var cheats = new[]
            {
                Tuple.Create("❤️ 回满全状态", "full_restore"),
                Tuple.Create("🪵 发10木10石", "give_materials"),
                Tuple.Create("🍚 发食物与水", "give_food_water"),
                Tuple.Create("🔪 发两把4耐小刀", "give_knife_pair"),
                Tuple.Create("🦺 发两件4耐白装", "give_armor_pair"),
                Tuple.Create("🪓 发木斧/木镐/锤子", "give_tools"),
                Tuple.Create("🌙 切换白天/夜晚", "toggle_day_night"),
                Tuple.Create("🧟 刷新4只丧尸", "spawn_zombies"),
                Tuple.Create("🧹 清空周边丧尸", "clear_zombies"),
                Tuple.Create("🏠 修满房门耐久", "repair_house_full"),
            };

            for (int i = 0; i < cheats.Length; i++)
            {
                int col = i % 5;
                int row = i / 5;
                var action = cheats[i].Item2;
                var b = MakeBtn(cheats[i].Item1, Color.FromArgb(35, 48, 41), TextMain, 10 + col * 160, 48 + row * 38, 152);
                b.Click += (s, e) => SendCheat(action, 4);
                bottom.Controls.Add(b);
            }

            bottom.Controls.Add(btnApply);
            bottom.Controls.Add(btnReset);
            bottom.Controls.Add(_lblStatus);
            Controls.Add(bottom);
        }

        private Button MakeBtn(string text, Color bg, Color fg, int x, int y, int w)
        {
            return new Button
            {
                Text = text,
                BackColor = bg,
                ForeColor = fg,
                FlatStyle = FlatStyle.Flat,
                Location = new Point(x, y),
                Size = new Size(w, 30),
                Cursor = Cursors.Hand
            };
        }

        private TabPage MakeGridTab(string title, Tuple<string, string, decimal, decimal, decimal, int>[] defs)
        {
            var tp = new TabPage(title) { BackColor = BgDark, AutoScroll = true, Padding = new Padding(12) };
            for (int i = 0; i < defs.Length; i++)
            {
                int col = i % 2;
                int row = i / 2;
                int x = 14 + col * 390;
                int y = 14 + row * 38;

                var lbl = new Label
                {
                    Text = defs[i].Item2,
                    ForeColor = TextMain,
                    Location = new Point(x, y + 5),
                    Size = new Size(235, 22)
                };
                var num = new NumericUpDown
                {
                    Minimum = defs[i].Item3,
                    Maximum = defs[i].Item4,
                    Increment = defs[i].Item5,
                    DecimalPlaces = defs[i].Item6,
                    Location = new Point(x + 240, y + 2),
                    Size = new Size(115, 26),
                    BackColor = Color.FromArgb(30, 38, 34),
                    ForeColor = Color.White
                };
                num.ValueChanged += (s, e) => UpdateDropSumLabel();
                _fields[defs[i].Item1] = num;
                tp.Controls.Add(lbl);
                tp.Controls.Add(num);
            }
            return tp;
        }

        private void SetVal(string key, double val)
        {
            if (!_fields.ContainsKey(key)) return;
            var n = _fields[key];
            decimal d = (decimal)val;
            if (d < n.Minimum) d = n.Minimum;
            if (d > n.Maximum) d = n.Maximum;
            n.Value = d;
        }

        private double GetVal(string key)
        {
            return (double)_fields[key].Value;
        }

        private void PopulateAll()
        {
            SetVal("p.baseAtk", _cfg.player.baseAtk);
            SetVal("p.baseDef", _cfg.player.baseDef);
            SetVal("p.agility", _cfg.player.agility);
            SetVal("p.maxHp", _cfg.player.maxHp);
            SetVal("p.maxSanity", _cfg.player.maxSanity);
            SetVal("p.maxFood", _cfg.player.maxFood);
            SetVal("p.maxWater", _cfg.player.maxWater);
            SetVal("p.sanityDrainPerMin", _cfg.player.sanityDrainPerMin);
            SetVal("p.foodDrainPerMin", _cfg.player.foodDrainPerMin);
            SetVal("p.waterDrainPerMin", _cfg.player.waterDrainPerMin);
            SetVal("p.safeHpRegenPerMin", _cfg.player.safeHpRegenPerMin);
            SetVal("p.sleepSanityRegenPerMin", _cfg.player.sleepSanityRegenPerMin);
            SetVal("p.sleepHpRegenMult", _cfg.player.sleepHpRegenMult);
            SetVal("p.unarmoredPoisonDps", _cfg.player.unarmoredPoisonDps);
            SetVal("p.unarmoredPoisonSec", _cfg.player.unarmoredPoisonSec);
            SetVal("p.safeHouseMaxDurability", _cfg.player.safeHouseMaxDurability);
            SetVal("p.safeHouseDrainPerMin", _cfg.player.safeHouseDrainPerMin);
            SetVal("p.repairDoorDurability", _cfg.player.repairDoorDurability);

            SetVal("z.hp", _cfg.zombie.hp);
            SetVal("z.atk", _cfg.zombie.atk);
            SetVal("z.def", _cfg.zombie.def);
            SetVal("z.agility", _cfg.zombie.agility);
            SetVal("z.attackIntervalSec", _cfg.zombie.attackIntervalSec);
            SetVal("z.viewRadiusTiles", _cfg.zombie.viewRadiusTiles);
            SetVal("z.spawnMinDistTiles", _cfg.zombie.spawnMinDistTiles);
            SetVal("z.hearingRadiusTiles", _cfg.zombie.hearingRadiusTiles);
            SetVal("z.dayAggroTiles", _cfg.zombie.dayAggroTiles);
            SetVal("z.nightAggroMult", _cfg.zombie.nightAggroMult);
            SetVal("z.daySpawnIntervalSec", _cfg.zombie.daySpawnIntervalSec);
            SetVal("z.nightSpawnRateMult", _cfg.zombie.nightSpawnRateMult);
            SetVal("z.maxAlive", _cfg.zombie.maxAlive);
            SetVal("z.despawnDistTiles", _cfg.zombie.despawnDistTiles);
            SetVal("z.despawnDelaySec", _cfg.zombie.despawnDelaySec);
            SetVal("z.dayDurationSec", _cfg.zombie.dayDurationSec);
            SetVal("z.nightDurationSec", _cfg.zombie.nightDurationSec);
            SetVal("z.timeScale", _cfg.zombie.timeScale);

            SetVal("a.whiteDef", _cfg.armor.whiteDef);
            SetVal("a.whiteMaxDurability", _cfg.armor.whiteMaxDurability);
            SetVal("a.dropChancePct", _cfg.armor.dropChancePct);
            SetVal("a.dropMinDurPct", _cfg.armor.dropMinDurPct);
            SetVal("a.dropMaxDurPct", _cfg.armor.dropMaxDurPct);
            SetVal("a.synthBonusMult", _cfg.armor.synthBonusMult);

            SetVal("w.knifeAtk", _cfg.weapon.knifeAtk);
            SetVal("w.knifeMaxDurability", _cfg.weapon.knifeMaxDurability);
            SetVal("w.knifeRangeTiles", _cfg.weapon.knifeRangeTiles);
            SetVal("w.knifeCooldownSec", _cfg.weapon.knifeCooldownSec);
            SetVal("w.axeAtk", _cfg.weapon.axeAtk);
            SetVal("w.axeMaxDurability", _cfg.weapon.axeMaxDurability);
            SetVal("w.pickaxeAtk", _cfg.weapon.pickaxeAtk);
            SetVal("w.pickaxeMaxDurability", _cfg.weapon.pickaxeMaxDurability);
            SetVal("w.hammerAtk", _cfg.weapon.hammerAtk);
            SetVal("w.hammerMaxDurability", _cfg.weapon.hammerMaxDurability);
            SetVal("w.hammerRepairDurCost", _cfg.weapon.hammerRepairDurCost);
            SetVal("w.ironHammerReinforceDurCost", _cfg.weapon.ironHammerReinforceDurCost);
            SetVal("w.dropChancePct", _cfg.weapon.dropChancePct);
            SetVal("w.dropMinDurPct", _cfg.weapon.dropMinDurPct);
            SetVal("w.dropMaxDurPct", _cfg.weapon.dropMaxDurPct);
            SetVal("w.synthBonusMult", _cfg.weapon.synthBonusMult);

            SetVal("m.woodDropPct", _cfg.material.woodDropPct);
            SetVal("m.stoneDropPct", _cfg.material.stoneDropPct);
            SetVal("m.ironDropPct", _cfg.material.ironDropPct);
            SetVal("m.maxStack", _cfg.material.maxStack);
            SetVal("m.repairDoorWoodCost", _cfg.material.repairDoorWoodCost);
            SetVal("m.repairDoorStoneCost", _cfg.material.repairDoorStoneCost);
            SetVal("m.reinforceDoorIronCost", _cfg.material.reinforceDoorIronCost);
            SetVal("m.reinforcedRepairExtraIronCost", _cfg.material.reinforcedRepairExtraIronCost);
            SetVal("m.treeChopHits", _cfg.material.treeChopHits);
            SetVal("m.treeWoodYield", _cfg.material.treeWoodYield);
            SetVal("m.rockMineHits", _cfg.material.rockMineHits);
            SetVal("m.rockStoneYield", _cfg.material.rockStoneYield);
            SetVal("m.carBreakHits", _cfg.material.carBreakHits);
            SetVal("m.carIronYield", _cfg.material.carIronYield);
            SetVal("m.kitchenLootPct", _cfg.material.kitchenLootPct);
            SetVal("m.livingLootPct", _cfg.material.livingLootPct);
            SetVal("m.bedroomGearPct", _cfg.material.bedroomGearPct);
            SetVal("m.bedroomHammerPct", _cfg.material.bedroomHammerPct);
            SetVal("m.extraFoodWaterRoomPct", _cfg.material.extraFoodWaterRoomPct);

            SetVal("f.riceDropPct", _cfg.food.riceDropPct);
            SetVal("f.flourDropPct", _cfg.food.flourDropPct);
            SetVal("f.riceRestore", _cfg.food.riceRestore);
            SetVal("f.flourRestore", _cfg.food.flourRestore);
            SetVal("f.maxStack", _cfg.food.maxStack);

            SetVal("wa.waterDropPct", _cfg.water.waterDropPct);
            SetVal("wa.waterRestore", _cfg.water.waterRestore);
            SetVal("wa.maxStack", _cfg.water.maxStack);

            SetVal("med.bandageDropPct", _cfg.medicine.bandageDropPct);
            SetVal("med.antidoteDropPct", _cfg.medicine.antidoteDropPct);
            SetVal("med.bandageHealHp", _cfg.medicine.bandageHealHp);
            SetVal("med.antidoteHealHp", _cfg.medicine.antidoteHealHp);
            SetVal("med.antidoteRestoreSanity", _cfg.medicine.antidoteRestoreSanity);
            SetVal("med.maxStack", _cfg.medicine.maxStack);
            UpdateDropSumLabel();
        }

        private void UpdateDropSumLabel()
        {
            if (_lblDropSum == null || !_fields.ContainsKey("med.antidoteDropPct")) return;
            double totalDrop =
                GetVal("f.riceDropPct") + GetVal("f.flourDropPct") +
                GetVal("m.woodDropPct") + GetVal("m.stoneDropPct") + GetVal("m.ironDropPct") +
                GetVal("wa.waterDropPct") + GetVal("a.dropChancePct") +
                GetVal("w.dropChancePct") + GetVal("med.bandageDropPct") + GetVal("med.antidoteDropPct");
            double noDrop = Math.Max(0, 100.0 - totalDrop);
            _lblDropSum.Text = string.Format("当前总掉落概率：{0:0.#}% ｜ 不掉落概率：{1:0.#}%", totalDrop, noDrop);
            _lblDropSum.ForeColor = totalDrop > 100 ? Color.IndianRed : Color.FromArgb(134, 239, 172);
        }

        private void ReadControlsIntoConfig()
        {
            _cfg.player.baseAtk = GetVal("p.baseAtk");
            _cfg.player.baseDef = GetVal("p.baseDef");
            _cfg.player.agility = GetVal("p.agility");
            _cfg.player.maxHp = GetVal("p.maxHp");
            _cfg.player.maxSanity = GetVal("p.maxSanity");
            _cfg.player.maxFood = GetVal("p.maxFood");
            _cfg.player.maxWater = GetVal("p.maxWater");
            _cfg.player.sanityDrainPerMin = GetVal("p.sanityDrainPerMin");
            _cfg.player.foodDrainPerMin = GetVal("p.foodDrainPerMin");
            _cfg.player.waterDrainPerMin = GetVal("p.waterDrainPerMin");
            _cfg.player.safeHpRegenPerMin = GetVal("p.safeHpRegenPerMin");
            _cfg.player.sleepSanityRegenPerMin = GetVal("p.sleepSanityRegenPerMin");
            _cfg.player.sleepHpRegenMult = GetVal("p.sleepHpRegenMult");
            _cfg.player.unarmoredPoisonDps = GetVal("p.unarmoredPoisonDps");
            _cfg.player.unarmoredPoisonSec = GetVal("p.unarmoredPoisonSec");
            _cfg.player.safeHouseMaxDurability = GetVal("p.safeHouseMaxDurability");
            _cfg.player.safeHouseDrainPerMin = GetVal("p.safeHouseDrainPerMin");
            _cfg.player.repairDoorDurability = GetVal("p.repairDoorDurability");

            _cfg.zombie.hp = GetVal("z.hp");
            _cfg.zombie.atk = GetVal("z.atk");
            _cfg.zombie.def = GetVal("z.def");
            _cfg.zombie.agility = GetVal("z.agility");
            _cfg.zombie.attackIntervalSec = GetVal("z.attackIntervalSec");
            _cfg.zombie.viewRadiusTiles = GetVal("z.viewRadiusTiles");
            _cfg.zombie.spawnMinDistTiles = GetVal("z.spawnMinDistTiles");
            _cfg.zombie.hearingRadiusTiles = GetVal("z.hearingRadiusTiles");
            _cfg.zombie.dayAggroTiles = GetVal("z.dayAggroTiles");
            _cfg.zombie.nightAggroMult = GetVal("z.nightAggroMult");
            _cfg.zombie.daySpawnIntervalSec = GetVal("z.daySpawnIntervalSec");
            _cfg.zombie.nightSpawnRateMult = GetVal("z.nightSpawnRateMult");
            _cfg.zombie.maxAlive = (int)GetVal("z.maxAlive");
            _cfg.zombie.despawnDistTiles = GetVal("z.despawnDistTiles");
            _cfg.zombie.despawnDelaySec = GetVal("z.despawnDelaySec");
            _cfg.zombie.dayDurationSec = GetVal("z.dayDurationSec");
            _cfg.zombie.nightDurationSec = GetVal("z.nightDurationSec");
            _cfg.zombie.timeScale = GetVal("z.timeScale");

            _cfg.armor.whiteDef = GetVal("a.whiteDef");
            _cfg.armor.whiteMaxDurability = (int)GetVal("a.whiteMaxDurability");
            _cfg.armor.dropChancePct = GetVal("a.dropChancePct");
            _cfg.armor.dropMinDurPct = GetVal("a.dropMinDurPct");
            _cfg.armor.dropMaxDurPct = GetVal("a.dropMaxDurPct");
            _cfg.armor.synthBonusMult = GetVal("a.synthBonusMult");

            _cfg.weapon.knifeAtk = GetVal("w.knifeAtk");
            _cfg.weapon.knifeMaxDurability = (int)GetVal("w.knifeMaxDurability");
            _cfg.weapon.knifeRangeTiles = GetVal("w.knifeRangeTiles");
            _cfg.weapon.knifeCooldownSec = GetVal("w.knifeCooldownSec");
            _cfg.weapon.axeAtk = GetVal("w.axeAtk");
            _cfg.weapon.axeMaxDurability = (int)GetVal("w.axeMaxDurability");
            _cfg.weapon.pickaxeAtk = GetVal("w.pickaxeAtk");
            _cfg.weapon.pickaxeMaxDurability = (int)GetVal("w.pickaxeMaxDurability");
            _cfg.weapon.hammerAtk = GetVal("w.hammerAtk");
            _cfg.weapon.hammerMaxDurability = (int)GetVal("w.hammerMaxDurability");
            _cfg.weapon.hammerRepairDurCost = (int)GetVal("w.hammerRepairDurCost");
            _cfg.weapon.ironHammerReinforceDurCost = (int)GetVal("w.ironHammerReinforceDurCost");
            _cfg.weapon.dropChancePct = GetVal("w.dropChancePct");
            _cfg.weapon.dropMinDurPct = GetVal("w.dropMinDurPct");
            _cfg.weapon.dropMaxDurPct = GetVal("w.dropMaxDurPct");
            _cfg.weapon.synthBonusMult = GetVal("w.synthBonusMult");

            _cfg.material.woodDropPct = GetVal("m.woodDropPct");
            _cfg.material.stoneDropPct = GetVal("m.stoneDropPct");
            _cfg.material.ironDropPct = GetVal("m.ironDropPct");
            _cfg.material.maxStack = (int)GetVal("m.maxStack");
            _cfg.material.repairDoorWoodCost = (int)GetVal("m.repairDoorWoodCost");
            _cfg.material.repairDoorStoneCost = (int)GetVal("m.repairDoorStoneCost");
            _cfg.material.reinforceDoorIronCost = (int)GetVal("m.reinforceDoorIronCost");
            _cfg.material.reinforcedRepairExtraIronCost = (int)GetVal("m.reinforcedRepairExtraIronCost");
            _cfg.material.treeChopHits = (int)GetVal("m.treeChopHits");
            _cfg.material.treeWoodYield = (int)GetVal("m.treeWoodYield");
            _cfg.material.rockMineHits = (int)GetVal("m.rockMineHits");
            _cfg.material.rockStoneYield = (int)GetVal("m.rockStoneYield");
            _cfg.material.carBreakHits = (int)GetVal("m.carBreakHits");
            _cfg.material.carIronYield = (int)GetVal("m.carIronYield");
            _cfg.material.kitchenLootPct = GetVal("m.kitchenLootPct");
            _cfg.material.livingLootPct = GetVal("m.livingLootPct");
            _cfg.material.bedroomGearPct = GetVal("m.bedroomGearPct");
            _cfg.material.bedroomHammerPct = GetVal("m.bedroomHammerPct");
            _cfg.material.extraFoodWaterRoomPct = GetVal("m.extraFoodWaterRoomPct");

            _cfg.food.riceDropPct = GetVal("f.riceDropPct");
            _cfg.food.flourDropPct = GetVal("f.flourDropPct");
            _cfg.food.riceRestore = GetVal("f.riceRestore");
            _cfg.food.flourRestore = GetVal("f.flourRestore");
            _cfg.food.maxStack = (int)GetVal("f.maxStack");

            _cfg.water.waterDropPct = GetVal("wa.waterDropPct");
            _cfg.water.waterRestore = GetVal("wa.waterRestore");
            _cfg.water.maxStack = (int)GetVal("wa.maxStack");

            _cfg.medicine.bandageDropPct = GetVal("med.bandageDropPct");
            _cfg.medicine.antidoteDropPct = GetVal("med.antidoteDropPct");
            _cfg.medicine.bandageHealHp = GetVal("med.bandageHealHp");
            _cfg.medicine.antidoteHealHp = GetVal("med.antidoteHealHp");
            _cfg.medicine.antidoteRestoreSanity = GetVal("med.antidoteRestoreSanity");
            _cfg.medicine.maxStack = (int)GetVal("med.maxStack");
        }

        private void SaveAndSync()
        {
            lock (_lock)
            {
                ReadControlsIntoConfig();
                _revision++;
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(_configPath));
                    File.WriteAllText(_configPath, _json.Serialize(_cfg), new UTF8Encoding(false));
                    _lblStatus.Text = string.Format("✅ 已保存并同步第 {0} 版配置（{1:HH:mm:ss}）", _revision, DateTime.Now);
                }
                catch (Exception ex)
                {
                    _lblStatus.Text = "保存失败：" + ex.Message;
                }
            }
        }

        private void SendCheat(string action, int val)
        {
            lock (_lock)
            {
                _cheatId++;
                _lastCheat = new LiveCheat { id = _cheatId, action = action, value = val };
                _lblStatus.Text = string.Format("⚡ 已下发战局指令：{0}（{1:HH:mm:ss}）", action, DateTime.Now);
            }
        }

        private void StartBridge()
        {
            try
            {
                _listener = new HttpListener();
                _listener.Prefixes.Add("http://127.0.0.1:5176/");
                _listener.Start();
                var th = new Thread(ListenLoop) { IsBackground = true };
                th.Start();
            }
            catch (Exception ex)
            {
                _lblStatus.Text = "端口 5176 监听失败（仍可写入配置文件）：" + ex.Message;
            }
        }

        private void ListenLoop()
        {
            while (_listener != null && _listener.IsListening)
            {
                try
                {
                    var ctx = _listener.GetContext();
                    ctx.Response.Headers.Add("Access-Control-Allow-Origin", "*");
                    ctx.Response.Headers.Add("Cache-Control", "no-store");
                    string body;
                    lock (_lock)
                    {
                        body = _json.Serialize(new SyncPayload { revision = _revision, config = _cfg, cheat = _lastCheat });
                    }
                    var bytes = Encoding.UTF8.GetBytes(body);
                    ctx.Response.ContentType = "application/json; charset=utf-8";
                    ctx.Response.ContentLength64 = bytes.Length;
                    ctx.Response.OutputStream.Write(bytes, 0, bytes.Length);
                    ctx.Response.OutputStream.Close();
                }
                catch { break; }
            }
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            try { if (_listener != null) _listener.Stop(); } catch { }
            base.OnFormClosed(e);
        }

        [STAThread]
        public static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Game2TunerForm());
        }
    }
}

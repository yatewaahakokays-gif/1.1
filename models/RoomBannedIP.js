const mongoose = require('mongoose');

const roomBannedIPSchema = new mongoose.Schema({
    roomId: {
        type: String,
        required: true,
        index: true
    },
    ip: {
        type: String,
        required: true
    },
    bannedBy: {
        type: String,
        default: 'admin'
    },
    reason: {
        type: String,
        default: '관리자에 의해 차단됨'  // 被管理员拉黑
    },
    bannedAt: {
        type: Date,
        default: Date.now
    },
    expiry: {
        type: Date,
        default: function() {
            // 默认封禁30天
            const now = new Date();
            return new Date(now.setDate(now.getDate() + 30));
        }
    },
    isActive: {
        type: Boolean,
        default: true
    }
}, { timestamps: true });

// 创建复合索引，确保每个房间的每个IP只有一个活跃的黑名单记录
roomBannedIPSchema.index({ roomId: 1, ip: 1 }, { unique: true });

const RoomBannedIP = mongoose.model('RoomBannedIP', roomBannedIPSchema);

module.exports = RoomBannedIP; 
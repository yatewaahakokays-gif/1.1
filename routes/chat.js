const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const ChatRoom = require('../models/ChatRoom');
const Message = require('../models/Message');
const multer = require('multer');
const path = require('path');
const sharp = require('sharp');
const fs = require('fs');
const QuickReply = require('../models/QuickReply');
const { uploadLimits } = require('../config/security');
const { uploadValidation } = require('../middleware/security');
const ProductInfo = require('../models/ProductInfo');
const PaymentInfo = require('../models/PaymentInfo');
const RoomBannedIP = require('../models/RoomBannedIP');

// 生成带user前缀的5位随机数字ID
function generateRoomId() {
    return 'user' + Math.floor(10000 + Math.random() * 90000).toString();
}

// 配置图片上传
const storage = multer.diskStorage({
    destination: uploadLimits.uploadDir,
    filename: function(req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, 'image-' + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({
    storage: storage,
    limits: { fileSize: uploadLimits.fileSize },
    fileFilter: function(req, file, cb) {
        // 检查MIME类型
        if (!uploadLimits.allowedMimeTypes.includes(file.mimetype)) {
            return cb(new Error('不支持的文件类型'));
        }
        cb(null, true);
    }
}).single('image');

// 创建聊天室
router.post('/rooms', authMiddleware, async (req, res) => {
    try {
        const { name, roomId } = req.body;

        // 验证房间名称
        if (!name || name.length < 2 || name.length > 50) {
            return res.status(400).json({ message: '채팅방 이름은 2~50자 사이여야 합니다' });
        }

        // 验证roomId格式
        if (!roomId || !roomId.match(/^[a-zA-Z0-9]{3,7}$/)) {
            return res.status(400).json({ message: '채팅방 ID는 3-7자리의 영문/숫자만 가능합니다' });
        }

        // 检查roomId是否已存在
        const existingRoom = await ChatRoom.findOne({ roomId });
        if (existingRoom) {
            return res.status(400).json({ message: '이미 사용 중인 채팅방 ID입니다' });
        }

        const chatRoom = new ChatRoom({
            name,
            roomId
        });

        await chatRoom.save();
        res.status(201).json(chatRoom);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// 获取聊天室列表
router.get('/rooms', authMiddleware, async (req, res) => {
    try {
        const rooms = await ChatRoom.find({ isActive: true }).sort({ createdAt: -1 });
        
        // 获取每个房间的最后一条消息
        const roomsWithLastMessage = await Promise.all(rooms.map(async (room) => {
            const lastMessage = await Message.findOne({ roomId: room._id })
                .sort({ createdAt: -1 })
                .limit(1);
                
            return {
                ...room.toObject(),
                lastMessage: lastMessage ? {
                    content: lastMessage.content,
                    type: lastMessage.type,
                    sender: lastMessage.sender,
                    createdAt: lastMessage.createdAt
                } : null
            };
        }));
        
        res.json(roomsWithLastMessage);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// 获取单个聊天室
router.get('/rooms/:id', async (req, res) => {
    try {
        const room = await ChatRoom.findOne({ roomId: req.params.id });
        if (!room) {
            return res.status(404).json({ message: '채팅방을 찾을 수 없습니다' });
        }
        res.json(room);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// 删除聊天室
router.delete('/rooms/:id', authMiddleware, async (req, res) => {
    try {
        const room = await ChatRoom.findById(req.params.id);
        if (!room) {
            return res.status(404).json({ message: '聊天室不存在' });
        }

        // 先广播删除消息
        if (req.socketHandler) {
            await req.socketHandler.broadcastRoomDeletion(room.roomId);
        }
        
        // 等待一小段时间确保消息发送
        await new Promise(resolve => setTimeout(resolve, 100));
        
        // 然后删除聊天室和相关消息
        await ChatRoom.findByIdAndDelete(req.params.id);
        await Message.deleteMany({ roomId: req.params.id });
        
        res.json({ message: '聊天室已删除', roomId: room.roomId });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// 获取聊天记录
router.get('/rooms/:id/messages', async (req, res) => {
    try {
        const room = await ChatRoom.findOne({ roomId: req.params.id });
        if (!room) {
            return res.status(404).json({ message: '채팅방을 찾을 수 없습니다' });
        }
        const messages = await Message.find({ roomId: room._id }).sort({ createdAt: 1 });
        res.json(messages);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// 上传图片
router.post('/upload', (req, res) => {
    upload(req, res, function(err) {
        if (err) {
            return res.status(400).json({ message: err.message });
        }
        
        if (!req.file) {
            return res.status(400).json({ message: '没有上传文件' });
        }

        // 使用sharp处理图片
        const processedImagePath = path.join(
            uploadLimits.uploadDir,
            'processed-' + req.file.filename
        );

        sharp(req.file.path)
            .resize(uploadLimits.maxWidth, uploadLimits.maxHeight, {
                fit: 'inside',
                withoutEnlargement: true
            })
            .jpeg({ quality: 80 })
            .toFile(processedImagePath)
            .then(() => {
                // 删除原始文件
                fs.unlink(req.file.path, () => {});
                const imageUrl = `/uploads/processed-${req.file.filename}`;
                res.json({ imageUrl });
            })
            .catch(error => {
                // 清理任何已上传的文件
                if (req.file) {
                    fs.unlink(req.file.path, () => {});
                }
                console.error('Upload error:', error);
                res.status(500).json({ message: error.message });
            });
    });
});

// 左侧快捷回复 API
router.get('/quick-replies/left', authMiddleware, async (req, res) => {
    try {
        const replies = await QuickReply.find({ type: 'left' }).sort('-createdAt');
        res.json(replies);
    } catch (error) {
        res.status(500).json({ message: '서버 오류가 발생했습니다' });
    }
});

router.post('/quick-replies/left', authMiddleware, async (req, res) => {
    try {
        const { content } = req.body;
        const newReply = new QuickReply({
            type: 'left',
            content
        });
        await newReply.save();
        res.json(newReply);
    } catch (error) {
        res.status(500).json({ message: '저장에 실패했습니다' });
    }
});

router.delete('/quick-replies/left/:id', authMiddleware, async (req, res) => {
    try {
        const reply = await QuickReply.findOneAndDelete({
            _id: req.params.id,
            type: 'left'
        });
        if (!reply) {
            return res.status(404).json({ message: '항목을 찾을 수 없습니다' });
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ message: '삭제에 실패했습니다' });
    }
});

// 右侧快捷回复 API
router.get('/quick-replies/right', authMiddleware, async (req, res) => {
    try {
        const replies = await QuickReply.find({ type: 'right' }).sort('-createdAt');
        res.json(replies);
    } catch (error) {
        res.status(500).json({ message: '서버 오류가 발생했습니다' });
    }
});

router.post('/quick-replies/right/:type', authMiddleware, async (req, res) => {
    try {
        const { type } = req.params;
        const data = req.body;
        
        const newReply = new QuickReply({
            type: 'right',
            replyType: type,
            content: data.name,
            settings: data.settings
        });
        
        await newReply.save();
        res.json(newReply);
    } catch (error) {
        res.status(500).json({ message: '저장에 실패했습니다' });
    }
});

router.delete('/quick-replies/right/:type/:id', authMiddleware, async (req, res) => {
    try {
        const reply = await QuickReply.findOneAndDelete({
            _id: req.params.id,
            type: 'right',
            replyType: req.params.type
        });
        if (!reply) {
            return res.status(404).json({ message: '항목을 찾을 수 없습니다' });
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ message: '삭제에 실패했습니다' });
        }
});

// 商品信息 API
router.get('/product-info/all', authMiddleware, async (req, res) => {
    try {
        const products = await ProductInfo.find().sort('-createdAt');
        const productsMap = {};
        // 只返回有效的商品信息
        products.forEach(product => {
            if (product && product.settings && product.settings.productName) {
                productsMap[product._id] = product;
            }
        });
        res.json(productsMap);
    } catch (error) {
        res.status(500).json({ message: '서버 오류가 발생했습니다' });
    }
});

router.get('/product-info/:id', authMiddleware, async (req, res) => {
    try {
        const product = await ProductInfo.findById(req.params.id);
        if (!product) {
            return res.status(404).json({ message: '상품을 찾을 수 없습니다' });
        }
        res.json(product);
    } catch (error) {
        res.status(500).json({ message: '서버 오류가 발생했습니다' });
    }
});

router.post('/product-info', authMiddleware, async (req, res) => {
    try {
        const { name, settings } = req.body;
        
        // 验证必要字段
        if (!name || !settings || !settings.productName) {
            return res.status(400).json({ message: '필수 입력 항목이 누락되었습니다' });
        }

        // 检查是否已存在相同名称的商品
        const existingProduct = await ProductInfo.findOne({ 'settings.productName': settings.productName });
        if (existingProduct) {
            return res.status(400).json({ message: '이미 존재하는 상품명입니다' });
        }

        const newProduct = new ProductInfo({
            name,
            settings: {
                ...settings,
                lastModified: new Date()
            }
        });
        
        await newProduct.save();
        res.json(newProduct);
    } catch (error) {
        console.error('Product info save error:', error);
        res.status(500).json({ message: '저장에 실패했습니다' });
    }
});

router.put('/product-info/:id', authMiddleware, async (req, res) => {
    try {
        const { settings, name } = req.body;
        
        // 验证请求数据
        if (!settings || !settings.productName) {
            return res.status(400).json({ message: '상품명은 필수 입력 항목입니다' });
        }

        // 检查ID格式
        if (!req.params.id.match(/^[0-9a-fA-F]{24}$/)) {
            return res.status(400).json({ message: '잘못된 상품 ID입니다' });
        }

        // 检查是否存在相同名称的其他商品
        const existingProduct = await ProductInfo.findOne({
            'settings.productName': settings.productName,
            _id: { $ne: req.params.id }
        });
        
        if (existingProduct) {
            return res.status(400).json({ message: '이미 존재하는 상품명입니다' });
        }

        // 获取现有产品
        const currentProduct = await ProductInfo.findById(req.params.id);
        if (!currentProduct) {
            return res.status(404).json({ message: '상품을 찾을 수 없습니다' });
        }

        // 更新产品信息
        currentProduct.name = name || settings.productName;
        currentProduct.settings = {
            ...settings,
            lastModified: new Date()
        };

        // 保存更新
        await currentProduct.save();
        res.json(currentProduct);
    } catch (error) {
        console.error('Update product info error:', error);
        if (error.name === 'ValidationError') {
            return res.status(400).json({ message: '입력값이 올바르지 않습니다', details: error.message });
        }
        res.status(500).json({ message: '수정에 실패했습니다', details: error.message });
    }
});

router.delete('/product-info/:id', authMiddleware, async (req, res) => {
    try {
        const product = await ProductInfo.findByIdAndDelete(req.params.id);
        if (!product) {
            return res.status(404).json({ message: '상품을 찾을 수 없습니다' });
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ message: '삭제에 실패했습니다' });
    }
});

// 支付信息 API
router.get('/payment-info/all', authMiddleware, async (req, res) => {
    try {
        const payments = await PaymentInfo.find().sort('-createdAt');
        const paymentsMap = {};
        payments.forEach(payment => {
            if (payment && payment.settings && payment.settings.paymentName) {
                paymentsMap[payment._id] = payment;
            }
        });
        res.json(paymentsMap);
    } catch (error) {
        res.status(500).json({ message: '서버 오류가 발생했습니다' });
    }
});

router.post('/payment-info', authMiddleware, async (req, res) => {
    try {
        const { name, settings } = req.body;
        if (!name || !settings || !settings.paymentName) {
            return res.status(400).json({ message: '필수 입력 항목이 누락되었습니다' });
        }
        const newPayment = new PaymentInfo({
            name,
            settings: {
                ...settings,
                lastModified: new Date()
            }
        });
        await newPayment.save();
        res.json(newPayment);
    } catch (error) {
        res.status(500).json({ message: '저장에 실패했습니다' });
    }
});

router.put('/payment-info/:id', authMiddleware, async (req, res) => {
    try {
        const { settings } = req.body;
        const payment = await PaymentInfo.findById(req.params.id);
        if (!payment) {
            return res.status(404).json({ message: '결제 정보를 찾을 수 없습니다' });
        }
        payment.settings = {
            ...settings,
            lastModified: new Date()
        };
        await payment.save();
        res.json(payment);
    } catch (error) {
        res.status(500).json({ message: '수정에 실패했습니다' });
    }
});

router.delete('/payment-info/:id', authMiddleware, async (req, res) => {
    try {
        const payment = await PaymentInfo.findByIdAndDelete(req.params.id);
        if (!payment) {
            return res.status(404).json({ message: '결제 정보를 찾을 수 없습니다' });
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ message: '삭제에 실패했습니다' });
    }
});

// 支付标题 API
router.get('/payment/titles', async (req, res) => {
    try {
        const titles = await PaymentInfo.findOne({ type: 'titles' });
        if (titles && titles.settings) {
            res.json(titles.settings);
        } else {
            res.json({
                title1: '국민은행',
                title2: '123-456-789',
                title3: '번개장터',
                title4: '500,000원'
            });
        }
    } catch (error) {
        res.status(500).json({ message: '서버 오류가 발생했습니다' });
    }
});

router.post('/payment/titles', authMiddleware, async (req, res) => {
    try {
        const { settings } = req.body;
        if (!settings || !settings.title1) {
            return res.status(400).json({ message: '필수 입력 항목이 누락되었습니다' });
        }

        let titles = await PaymentInfo.findOne({ type: 'titles' });
        
        if (titles) {
            titles.settings = settings;
            await titles.save();
        } else {
            titles = new PaymentInfo({
                name: 'Payment Titles',
                type: 'titles',
                settings: settings
            });
            await titles.save();
        }
        
        res.json(settings);
    } catch (error) {
        res.status(500).json({ message: '저장에 실패했습니다' });
    }
});

// 获取聊天室用户列表
router.get('/rooms/:id/users', authMiddleware, async (req, res) => {
    try {
        console.log(`正在获取房间用户列表，房间ID: ${req.params.id}`);
        const roomId = req.params.id;
        
        // 查找房间
        const room = await ChatRoom.findOne({ roomId });
        if (!room) {
            console.log(`找不到房间: ${roomId}`);
            return res.status(404).json({ message: '채팅방을 찾을 수 없습니다' });
        }
        
        console.log(`找到房间: ${roomId}, 房间MongoDB ID: ${room._id}`);
        
        // 获取连接到该房间的用户信息
        if (!req.socketHandler && !req.app.locals.socketHandler) {
            console.log(`找不到socketHandler，req.socketHandler: ${!!req.socketHandler}, req.app.locals.socketHandler: ${!!req.app.locals.socketHandler}`);
            return res.status(500).json({ message: 'Socket 핸들러를 찾을 수 없습니다' });
        }
        
        // 尝试从两个可能的位置获取socketHandler
        const socketHandler = req.socketHandler || req.app.locals.socketHandler;
        
        if (!socketHandler.getRoomUsers) {
            console.log('socketHandler没有getRoomUsers方法');
            return res.status(500).json({ message: 'Socket 핸들러에 getRoomUsers 메소드가 없습니다' });
        }
        
        // 从socket handler获取房间用户
        const users = socketHandler.getRoomUsers(roomId);
        console.log(`房间 ${roomId} 用户列表:`, users);
        
        // 即使没有用户也返回一个空数组
        res.json({
            roomId,
            users: Array.isArray(users) ? users.map(user => ({
                ip: user.ip || '알 수 없음',
                isAdmin: !!user.isAdmin,
                connectedAt: user.connectedAt || new Date()
            })) : []
        });
    } catch (error) {
        console.error('获取房间用户失败:', error);
        res.status(500).json({ 
            message: '사용자 목록을 가져오지 못했습니다',
            error: error.message 
        });
    }
});

// 房间IP黑名单API

// 获取房间黑名单列表
router.options('/rooms/:id/banned-ips', (req, res) => {
    // 处理预检请求
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(200).end();
});

router.get('/rooms/:id/banned-ips', async (req, res) => {
    try {
        console.log(`获取房间黑名单列表，房间ID: ${req.params.id}`);
        const roomId = req.params.id;
        
        // 添加CORS头部
        res.header('Access-Control-Allow-Origin', '*');
        res.header('Access-Control-Allow-Methods', 'GET');
        res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        
        // 对于没有认证的请求，检查基本认证头部
        if (!req.headers.authorization) {
            console.log(`未经认证的黑名单请求, IP: ${req.ip}`);
            return res.json({
                roomId,
                bannedIPs: [] // 未授权请求返回空列表
            });
        }
        
        // 验证认证令牌
        try {
            // 简单验证，只检查是否存在token
            const token = req.headers.authorization.replace('Bearer ', '');
            if (!token) {
                throw new Error('无效的认证令牌');
            }
        } catch (authError) {
            console.log(`黑名单认证失败: ${authError.message}`);
            return res.json({
                roomId,
                bannedIPs: [] // 认证失败返回空列表
            });
        }
        
        // 查找房间
        const room = await ChatRoom.findOne({ roomId });
        if (!room) {
            console.log(`找不到房间: ${roomId}`);
            return res.status(404).json({ message: '채팅방을 찾을 수 없습니다' });
        }
        
        console.log(`找到房间: ${roomId}, MongoDB ID: ${room._id}`);
        
        // 获取活跃的黑名单记录
        const bannedIPs = await RoomBannedIP.find({ 
            roomId, 
            isActive: true,
            expiry: { $gt: new Date() } // 只获取未过期的
        }).sort({ bannedAt: -1 });
        
        console.log(`房间 ${roomId} 黑名单记录数量: ${bannedIPs.length}`);
        
        res.json({
            roomId,
            bannedIPs: bannedIPs.map(ban => ({
                ip: ban.ip,
                reason: ban.reason,
                bannedAt: ban.bannedAt,
                expiry: ban.expiry
            }))
        });
    } catch (error) {
        console.error('获取黑名单失败:', error);
        res.status(500).json({ message: '차단 목록을 가져오지 못했습니다' });
    }
});

// 添加IP到黑名单
router.options('/rooms/:id/banned-ips', (req, res) => {
    // 处理预检请求
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(200).end();
});

router.post('/rooms/:id/banned-ips', async (req, res) => {
    try {
        const roomId = req.params.id;
        const { ip, reason, days } = req.body;
        
        console.log(`尝试将IP ${ip} 添加到房间 ${roomId} 的黑名单`);
        
        // 添加CORS头部
        res.header('Access-Control-Allow-Origin', '*');
        res.header('Access-Control-Allow-Methods', 'POST');
        res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        
        // 验证认证令牌
        if (!req.headers.authorization) {
            console.log(`未经认证的添加黑名单请求, IP: ${req.ip}`);
            return res.status(401).json({ 
                message: '관리자 인증이 필요합니다',
                success: false 
            });
        }
        
        try {
            // 简单验证，只检查是否存在token
            const token = req.headers.authorization.replace('Bearer ', '');
            if (!token) {
                throw new Error('无效的认证令牌');
            }
        } catch (authError) {
            console.log(`黑名单添加认证失败: ${authError.message}`);
            return res.status(401).json({ 
                message: '관리자 인증이 실패했습니다', 
                success: false 
            });
        }
        
        // 验证参数
        if (!ip) {
            return res.status(400).json({ message: 'IP 주소가 필요합니다' });
        }
        
        // 查找房间
        const room = await ChatRoom.findOne({ roomId });
        if (!room) {
            return res.status(404).json({ message: '채팅방을 찾을 수 없습니다' });
        }
        
        // 计算过期时间
        const now = new Date();
        const expiry = new Date(now.setDate(now.getDate() + (days || 30)));
        
        // 创建或更新黑名单记录
        let bannedIP = await RoomBannedIP.findOne({ roomId, ip });
        
        if (bannedIP) {
            // 更新现有记录
            bannedIP.reason = reason || bannedIP.reason;
            bannedIP.bannedAt = new Date();
            bannedIP.expiry = expiry;
            bannedIP.isActive = true;
            await bannedIP.save();
        } else {
            // 创建新记录
            bannedIP = new RoomBannedIP({
                roomId,
                ip,
                reason: reason || '관리자에 의해 차단됨',
                expiry,
                isActive: true
            });
            await bannedIP.save();
        }
        
        // 通知Socket处理程序踢出该IP的用户
        const socketHandler = req.socketHandler || req.app.locals.socketHandler;
        if (socketHandler && socketHandler.kickUsersByIP) {
            socketHandler.kickUsersByIP(roomId, ip);
        }
        
        res.json({ 
            success: true, 
            message: `${ip} 주소가 ${days || 30}일 동안 차단되었습니다`, 
            bannedIP 
        });
    } catch (error) {
        console.error('添加黑名单失败:', error);
        res.status(500).json({ message: 'IP 차단에 실패했습니다' });
    }
});

// 从黑名单中移除IP
router.options('/rooms/:roomId/banned-ips/:ip', (req, res) => {
    // 处理预检请求
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(200).end();
});

router.delete('/rooms/:roomId/banned-ips/:ip', async (req, res) => {
    try {
        const { roomId, ip } = req.params;
        
        console.log(`尝试将IP ${ip} 从房间 ${roomId} 的黑名单中移除`);
        
        // 添加CORS头部
        res.header('Access-Control-Allow-Origin', '*');
        res.header('Access-Control-Allow-Methods', 'DELETE');
        res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        
        // 验证认证令牌
        if (!req.headers.authorization) {
            console.log(`未经认证的解除黑名单请求, IP: ${req.ip}`);
            return res.status(401).json({ 
                message: '관리자 인증이 필요합니다',
                success: false 
            });
        }
        
        try {
            // 简单验证，只检查是否存在token
            const token = req.headers.authorization.replace('Bearer ', '');
            if (!token) {
                throw new Error('无效的认证令牌');
            }
        } catch (authError) {
            console.log(`黑名单解除认证失败: ${authError.message}`);
            return res.status(401).json({ 
                message: '관리자 인증이 실패했습니다', 
                success: false 
            });
        }
        
        // 确保URL编码的IP地址被正确解码
        const decodedIP = decodeURIComponent(ip);
        
        // 查找房间
        const room = await ChatRoom.findOne({ roomId });
        if (!room) {
            return res.status(404).json({ message: '채팅방을 찾을 수 없습니다' });
        }
        
        // 查找并设置为非活跃
        const bannedIP = await RoomBannedIP.findOne({ roomId, ip: decodedIP });
        if (!bannedIP) {
            return res.status(404).json({ message: '차단된 IP를 찾을 수 없습니다' });
        }
        
        bannedIP.isActive = false;
        await bannedIP.save();
        
        res.json({ 
            success: true, 
            message: `${decodedIP} 주소의 차단이 해제되었습니다` 
        });
    } catch (error) {
        console.error('解除黑名单失败:', error);
        res.status(500).json({ message: 'IP 차단 해제에 실패했습니다' });
    }
});

// 修改消息
router.put('/messages/:id', authMiddleware, async (req, res) => {
    try {
        const { content } = req.body;
        
        if (!content || content.trim() === '') {
            return res.status(400).json({ message: '메시지 내용이 비어있습니다' });
        }
        
        const message = await Message.findById(req.params.id);
        if (!message) {
            return res.status(404).json({ message: '메시지가 존재하지 않습니다' });
        }
        
        // 只允许编辑文本类型的消息
        if (message.type !== 'text') {
            return res.status(400).json({ message: '텍스트 메시지만 편집할 수 있습니다' });
        }
        
        // 更新消息内容
        message.content = content;
        await message.save();
        
        // 如果使用了Socket.IO，可以通知所有客户端消息已更新
        if (req.socketHandler) {
            const room = await ChatRoom.findById(message.roomId);
            if (room) {
                req.socketHandler.broadcastMessageUpdate(room.roomId, message);
            }
        }
        
        res.json({ message: '메시지가 업데이트되었습니다', updatedMessage: message });
    } catch (error) {
        console.error('修改消息错误:', error);
        res.status(500).json({ message: '서버 오류로 메시지를 수정할 수 없습니다' });
    }
});

// 删除消息
router.delete('/messages/:id', authMiddleware, async (req, res) => {
    try {
        const message = await Message.findById(req.params.id);
        if (!message) {
            return res.status(404).json({ message: '메시지가 존재하지 않습니다' });
        }
        
        // 保存房间ID用于之后的通知
        const roomId = message.roomId;
        const messageId = message._id;
        
        // 删除消息
        await Message.findByIdAndDelete(req.params.id);
        
        // 通知所有客户端消息已删除
        if (req.socketHandler) {
            const room = await ChatRoom.findById(roomId);
            if (room) {
                req.socketHandler.broadcastMessageDeletion(room.roomId, messageId);
            }
        }
        
        res.json({ message: '메시지가 삭제되었습니다', deletedMessageId: messageId });
    } catch (error) {
        console.error('删除消息错误:', error);
        res.status(500).json({ message: '서버 오류로 메시지를 삭제할 수 없습니다' });
    }
});

// 刷新用户聊天室
router.post('/rooms/:id/refresh-users', authMiddleware, async (req, res) => {
    try {
        const { adminSocketId } = req.body;
        const roomId = req.params.id;
        
        // 使用roomId查找而不是_id
        const room = await ChatRoom.findOne({ roomId });
        if (!room) {
            return res.status(404).json({ message: '채팅방을 찾을 수 없습니다' });
        }
        
        // 通知所有客户端刷新页面，除了管理员
        if (req.socketHandler) {
            await req.socketHandler.broadcastUserRefresh(room._id, adminSocketId);
        }
        
        res.json({ message: '새로고침 신호를 보냈습니다', success: true });
    } catch (error) {
        console.error('刷新用户错误:', error);
        res.status(500).json({ message: '서버 오류로 사용자를 새로고침할 수 없습니다' });
    }
});

module.exports = router; 
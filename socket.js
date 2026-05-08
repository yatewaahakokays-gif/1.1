const ChatRoom = require('./models/ChatRoom');
const Message = require('./models/Message');
const RoomBannedIP = require('./models/RoomBannedIP');

module.exports = (io) => {
  const connectedUsers = new Map();
  // 存储用户IP和连接时间的映射
  const userDetails = new Map();
  // 存储管理员socket到订阅的房间的映射
  const adminSubscriptions = new Map();

  // 检查用户IP是否在房间黑名单中
  async function isIPBannedInRoom(ip, roomId) {
    if (!ip || !roomId) return false;
    
    try {
      // 查询活跃且未过期的封禁记录
      const bannedRecord = await RoomBannedIP.findOne({
        roomId,
        ip,
        isActive: true,
        expiry: { $gt: new Date() }
      });
      
      return !!bannedRecord;
    } catch (error) {
      console.error(`检查IP ${ip} 在房间 ${roomId} 的封禁状态时出错:`, error);
      return false;
    }
  }

  io.on('connection', (socket) => {
    console.log('New client connected');
    
    // 存储用户IP信息
    const clientIp = socket.handshake.headers['x-forwarded-for'] || 
                     socket.handshake.address || 
                     '알 수 없음';
    
    userDetails.set(socket.id, {
      ip: clientIp,
      connectedAt: new Date()
    });

    socket.on('joinRoom', async ({ roomId, userType }) => {
      try {
        // 验证roomId格式
        if (!roomId || !roomId.match(/^[a-zA-Z0-9]{3,7}$/)) {
          socket.emit('roomError', { message: 'Invalid room ID format' });
          socket.disconnect(true);
          return;
        }

        const room = await ChatRoom.findOne({ roomId, isActive: true });
        if (!room) {
          socket.emit('roomError', { message: 'Room not found or inactive' });
          socket.disconnect(true);
          return;
        }

        // 检查用户IP是否被封禁
        const isBanned = await isIPBannedInRoom(clientIp, roomId);
        if (isBanned) {
          console.log(`用户IP ${clientIp} 已被房间 ${roomId} 封禁，保持连接中状态`);
          // 不发送错误消息，不断开连接，让用户一直停留在连接状态
          // 注意：我们不加入房间，也不返回任何消息，这会导致前端一直处于"连接中"状态
          return;
        }

        socket.join(room._id.toString());
        const isAdmin = userType === 'admin';
        connectedUsers.set(socket.id, {
          roomId: room._id.toString(),
          roomIdentifier: roomId,  // 存储原始roomId，便于查询
          userType,
          isAdmin
        });
        
        // 更新用户详情
        const userDetail = userDetails.get(socket.id);
        if (userDetail) {
          userDetail.isAdmin = isAdmin;
          userDetail.roomId = roomId;
        }
        
        room.onlineCount += 1;
        room.lastActive = new Date();
        await room.save();
        
        io.to(room._id.toString()).emit('userJoined', { onlineCount: room.onlineCount });
        
        // 如果是普通用户加入，发送未读通知
        if (!isAdmin) {
          io.emit('roomLastMessageUpdate', {
            roomId: roomId,
            lastMessage: null,
            hasUnread: true,
            updateTime: new Date(),
            userJoined: true
          });
        }
        
        // 如果是管理员加入，清除该房间的未读状态
        if (isAdmin) {
          io.emit('clearUnread', { roomId });
        }
        
        notifyRoomUserChange(roomId);
      } catch (error) {
        console.error('Join room error:', error);
        socket.emit('roomError', { message: 'Failed to join room' });
        socket.disconnect(true);
      }
    });

    // 管理员订阅房间用户列表更新
    socket.on('subscribeToRoomUsers', ({ roomId }) => {
      if (!roomId) return;
      
      // 记录管理员订阅
      adminSubscriptions.set(socket.id, roomId);
      
      // 立即发送一次当前用户列表
      const users = getRoomUsers(roomId);
      socket.emit('roomUsersUpdate', { roomId, users });
    });
    
    // 取消订阅
    socket.on('unsubscribeFromRoomUsers', () => {
      adminSubscriptions.delete(socket.id);
    });

    socket.on('message', async (data) => {
      try {
        const { content, type } = data;
        const userInfo = connectedUsers.get(socket.id);
        
        if (!userInfo) {
          socket.emit('roomError', { message: 'Not connected to any room' });
          socket.disconnect(true);
          return;
        }

        const room = await ChatRoom.findById(userInfo.roomId);
        if (!room || !room.isActive) {
          socket.emit('roomDeleted');
          socket.disconnect(true);
          return;
        }

        const message = new Message({
          roomId: room._id,
          content,
          type,
          sender: userInfo.userType
        });
        await message.save();

        room.lastActive = new Date();
        await room.save();

        // 向其他用户发送消息
        socket.broadcast.to(userInfo.roomId).emit('message', {
          ...message.toObject(),
          isSelf: false
        });
        
        // 向发送者发送消息
        socket.emit('message', {
          ...message.toObject(),
          isSelf: true
        });

        // 广播房间最后消息更新，包含未读状态
        io.emit('roomLastMessageUpdate', {
          roomId: userInfo.roomIdentifier,
          lastMessage: {
            content: message.content,
            type: message.type,
            sender: message.sender,
            createdAt: message.createdAt
          },
          hasUnread: true,
          updateTime: new Date()
        });
      } catch (error) {
        console.error('Message error:', error);
        socket.emit('roomError', { message: 'Failed to send message' });
      }
    });

    socket.on('orderConfirmation', async (data) => {
      try {
        const userInfo = connectedUsers.get(socket.id);
        if (!userInfo || userInfo.userType !== 'user') {
          return;
        }

        const { messageId, confirmed } = data;
        const room = await ChatRoom.findById(userInfo.roomId);
        if (!room || !room.isActive) {
          socket.emit('roomDeleted');
          socket.disconnect(true);
          return;
        }

        // 广播订单确认状态变更给房间内所有用户
        io.to(userInfo.roomId).emit('orderStatusChanged', {
          messageId,
          confirmed,
          timestamp: new Date()
        });
      } catch (error) {
        console.error('Order confirmation error:', error);
      }
    });

    socket.on('disconnect', async () => {
      const userInfo = connectedUsers.get(socket.id);
      if (userInfo) {
        try {
          const room = await ChatRoom.findById(userInfo.roomId);
          if (room) {
            room.onlineCount = Math.max(0, room.onlineCount - 1);
            await room.save();
            io.to(userInfo.roomId).emit('userLeft', { onlineCount: room.onlineCount });
            
            // 如果是普通用户断开连接，通知订阅的管理员
            if (userInfo.roomIdentifier) {
              notifyRoomUserChange(userInfo.roomIdentifier);
            }
          }
        } catch (error) {
          console.error('Disconnect error:', error);
        }
        connectedUsers.delete(socket.id);
      }
      
      // 移除用户详情和订阅
      userDetails.delete(socket.id);
      adminSubscriptions.delete(socket.id);
    });
    
    // 管理员加入监控频道
    socket.on('joinAdminRoom', ({ token }) => {
      if (!token) return;
      
      // 这里可以添加token验证逻辑
      socket.join('admin-room');
      console.log('Admin joined monitoring channel');
    });
    
    // 管理员请求所有房间的在线人数
    socket.on('requestRoomsOnlineCount', async () => {
      try {
        const rooms = await ChatRoom.find({ isActive: true });
        socket.emit('roomsUpdate', rooms);
      } catch (error) {
        console.error('Request rooms online count error:', error);
      }
    });
  });
  
  // 通知订阅了特定房间的管理员用户列表变更
  function notifyRoomUserChange(roomId) {
    if (!roomId) return;
    
    const users = getRoomUsers(roomId);
    
    // 找到所有订阅了这个房间的管理员socket
    for (const [socketId, subscribedRoomId] of adminSubscriptions.entries()) {
      if (subscribedRoomId === roomId) {
        const adminSocket = io.sockets.sockets.get(socketId);
        if (adminSocket) {
          adminSocket.emit('roomUsersUpdate', { roomId, users });
        }
      }
    }
  }
  
  // 获取房间用户列表
  function getRoomUsers(roomId) {
    if (!roomId) {
      console.log('getRoomUsers: 没有提供roomId');
      return [];
    }
    
    console.log(`getRoomUsers: 查找房间 ${roomId} 的用户`);
    
    const users = [];
    
    try {
      for (const [socketId, userInfo] of connectedUsers.entries()) {
        // 检查用户是否在指定房间
        if (userInfo && userInfo.roomIdentifier === roomId) {
          const userDetail = userDetails.get(socketId);
          if (userDetail) {
            users.push({
              ip: userDetail.ip || '알 수 없음',
              isAdmin: userInfo.isAdmin || false,
              connectedAt: userDetail.connectedAt || new Date()
            });
          }
        }
      }
      
      console.log(`getRoomUsers: 找到 ${users.length} 个用户在房间 ${roomId}`);
      
    } catch (error) {
      console.error(`getRoomUsers: 获取房间 ${roomId} 用户时出错:`, error);
    }
    
    return users;
  }

  // 踢出房间中指定IP的所有用户
  async function kickUsersByIP(roomId, ipToBan) {
    if (!roomId || !ipToBan) return;
    
    console.log(`正在踢出房间 ${roomId} 中IP为 ${ipToBan} 的用户`);
    
    try {
      // 首先找到房间的MongoDB ID
      const room = await ChatRoom.findOne({ roomId });
      if (!room) {
        console.log(`踢出用户失败: 找不到房间 ${roomId}`);
        return;
      }
      
      const roomMongoId = room._id.toString();
      let kickedCount = 0;
      
      // 查找所有匹配的连接
      for (const [socketId, userInfo] of connectedUsers.entries()) {
        if (userInfo.roomIdentifier === roomId) {
          const userDetail = userDetails.get(socketId);
          
          if (userDetail && userDetail.ip === ipToBan) {
            const socket = io.sockets.sockets.get(socketId);
            if (socket) {
              // 不发送封禁消息，保持连接但不响应，让用户卡在加载状态
              // 从connectedUsers中移除但不断开连接
              connectedUsers.delete(socketId);
              
              // 让用户离开房间但保持socket连接
              socket.leave(roomMongoId);
              kickedCount++;
            }
          }
        }
      }
      
      if (kickedCount > 0) {
        console.log(`已踢出房间 ${roomId} 中 ${kickedCount} 个IP为 ${ipToBan} 的用户`);
        
        // 更新房间在线人数
        room.onlineCount = Math.max(0, room.onlineCount - kickedCount);
        await room.save();
        
        // 通知房间内其他用户
        io.to(roomMongoId).emit('userLeft', { onlineCount: room.onlineCount });
        
        // 通知订阅的管理员
        notifyRoomUserChange(roomId);
      } else {
        console.log(`房间 ${roomId} 中没有找到IP为 ${ipToBan} 的在线用户`);
      }
    } catch (error) {
      console.error(`踢出IP ${ipToBan} 的用户时出错:`, error);
    }
  }

  // 添加广播删除聊天室的方法
  return {
    broadcastRoomDeletion: async (roomId) => {
      try {
        const room = await ChatRoom.findOne({ roomId });
        if (room) {
          const roomIdStr = room._id.toString();
          // 向房间内所有用户广播删除消息
          io.to(roomIdStr).emit('roomDeleted');
          // 强制所有用户离开房间
          const sockets = await io.in(roomIdStr).fetchSockets();
          sockets.forEach(socket => {
            socket.leave(roomIdStr);
            connectedUsers.delete(socket.id);
          });
        }
      } catch (error) {
        console.error('Broadcast room deletion error:', error);
      }
    },
    
    // 提供获取房间用户的方法
    getRoomUsers,
    
    // 提供踢出用户的方法
    kickUsersByIP,
    
    // 广播消息更新
    broadcastMessageUpdate: async (roomId, message) => {
      try {
        const room = await ChatRoom.findOne({ roomId });
        if (room) {
          const roomIdStr = room._id.toString();
          // 向房间内所有用户广播消息更新
          io.to(roomIdStr).emit('messageUpdated', message);
        }
      } catch (error) {
        console.error('Broadcast message update error:', error);
      }
    },
    
    // 广播消息删除
    broadcastMessageDeletion: async (roomId, messageId) => {
      try {
        const room = await ChatRoom.findOne({ roomId });
        if (room) {
          const roomIdStr = room._id.toString();
          // 向房间内所有用户广播消息删除
          io.to(roomIdStr).emit('messageDeleted', { messageId });
        }
      } catch (error) {
        console.error('Broadcast message deletion error:', error);
      }
    },
    
    // 广播用户刷新
    broadcastUserRefresh: async (roomId, adminSocketId) => {
      try {
        if (roomId) {
          // 向所有除了管理员之外的用户广播刷新请求
          const sockets = await io.in(roomId.toString()).fetchSockets();
          for (const socket of sockets) {
            // 不向发起刷新的管理员广播
            if (socket.id !== adminSocketId) {
              socket.emit('forceRefresh');
            }
          }
        }
      } catch (error) {
        console.error('Broadcast user refresh error:', error);
      }
    }
  };
}; 
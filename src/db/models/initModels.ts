import { Sequelize } from 'sequelize';

import { UserModel } from './User.model';
import { ProfileModel } from './profile.model';
import { FriendRequestModel } from './friendRequest.model';
import { DirectMessageModel } from './directMessage.model';
import { RaceSessionModel } from './raceSession.model';
import { PredictionModel } from './prediction.model';
import { PronosticModel } from './pronostic.model';
import { PronosticDetailModel } from './pronosticDetail.model';
import { ChatChannelModel } from './chatChannel.model';
import { ChannelMessageModel } from './channelMessage.model';
import { LeagueModel } from './League.model';
import { LeagueMemberModel } from './LeagueMember.model';
import { BadgeModel } from './badge.model';
import { BadgeRuleModel } from './badgeRule.model';
import { UserBadgeModel } from './userBadge.model';
import { GamePlayModel } from './gamePlay.model';
import { PushTokenModel } from './pushToken.model';
import { SeasonModel } from './season.model';
import { PredictionRewardOptionModel } from './predictionRewardOption.model';
import { ChampionshipScoreEventModel } from './championshipScoreEvent.model';
import { SeasonScoreModel } from './seasonScore.model';
import { SeasonFinalStandingModel } from './seasonFinalStanding.model';
import { GarageWalletModel } from './garageWallet.model';
import { GarageTransactionModel } from './garageTransaction.model';

export function initModels(sequelize: Sequelize) {
  UserModel.initModel(sequelize);
  ProfileModel.initModel(sequelize);
  FriendRequestModel.initModel(sequelize);
  DirectMessageModel.initModel(sequelize);
  RaceSessionModel.initModel(sequelize);
  PredictionModel.initModel(sequelize);
  PronosticModel.initModel(sequelize);
  PronosticDetailModel.initModel(sequelize);
  ChatChannelModel.initModel(sequelize);
  ChannelMessageModel.initModel(sequelize);
  LeagueModel.initModel(sequelize);
  LeagueMemberModel.initModel(sequelize);
  BadgeModel.initModel(sequelize);
  BadgeRuleModel.initModel(sequelize);
  UserBadgeModel.initModel(sequelize);
  GamePlayModel.initModel(sequelize);
  PushTokenModel.initModel(sequelize);

  // Migration « no simulated gambling » : championnat par saison + crédits Garage.
  SeasonModel.initModel(sequelize);
  PredictionRewardOptionModel.initModel(sequelize);
  ChampionshipScoreEventModel.initModel(sequelize);
  SeasonScoreModel.initModel(sequelize);
  SeasonFinalStandingModel.initModel(sequelize);
  GarageWalletModel.initModel(sequelize);
  GarageTransactionModel.initModel(sequelize);

  UserModel.hasOne(ProfileModel, { as: 'profile', foreignKey: 'userId' });
  ProfileModel.belongsTo(UserModel, { as: 'user', foreignKey: 'userId' });

  UserModel.hasMany(FriendRequestModel, { as: 'sentRequests', foreignKey: 'senderId' });
  UserModel.hasMany(FriendRequestModel, { as: 'receivedRequests', foreignKey: 'receiverId' });
  FriendRequestModel.belongsTo(UserModel, { as: 'sender', foreignKey: 'senderId' });
  FriendRequestModel.belongsTo(UserModel, { as: 'receiver', foreignKey: 'receiverId' });

  UserModel.hasMany(DirectMessageModel, { as: 'sentDMs', foreignKey: 'senderId' });
  UserModel.hasMany(DirectMessageModel, { as: 'receivedDMs', foreignKey: 'receiverId' });
  DirectMessageModel.belongsTo(UserModel, { as: 'sender', foreignKey: 'senderId' });
  DirectMessageModel.belongsTo(UserModel, { as: 'receiver', foreignKey: 'receiverId' });

  RaceSessionModel.hasMany(PredictionModel, { as: 'predictions', foreignKey: 'sessionId' });
  PredictionModel.belongsTo(RaceSessionModel, { as: 'session', foreignKey: 'sessionId' });

  RaceSessionModel.hasMany(ChatChannelModel, { as: 'chatChannels', foreignKey: 'sessionId' });
  ChatChannelModel.belongsTo(RaceSessionModel, { as: 'session', foreignKey: 'sessionId' });

  PredictionModel.hasMany(PronosticModel, { as: 'pronostics', foreignKey: 'predictionId' });
  PronosticModel.belongsTo(PredictionModel, { as: 'prediction', foreignKey: 'predictionId' });

  UserModel.hasMany(PronosticModel, { as: 'pronostics', foreignKey: 'userId' });
  PronosticModel.belongsTo(UserModel, { as: 'user', foreignKey: 'userId' });

  PronosticModel.hasOne(PronosticDetailModel, { as: 'detail', foreignKey: 'pronosticId' });
  PronosticDetailModel.belongsTo(PronosticModel, { as: 'pronostic', foreignKey: 'pronosticId' });

  ChatChannelModel.hasMany(ChannelMessageModel, { as: 'messages', foreignKey: 'channelId' });
  ChannelMessageModel.belongsTo(ChatChannelModel, { as: 'channel', foreignKey: 'channelId' });

  UserModel.hasMany(ChannelMessageModel, { as: 'messagesSent', foreignKey: 'senderId' });
  ChannelMessageModel.belongsTo(UserModel, { as: 'sender', foreignKey: 'senderId' });

  UserModel.hasMany(LeagueModel, { as: 'ownedLeagues', foreignKey: 'ownerUserId' });
  LeagueModel.belongsTo(UserModel, { as: 'owner', foreignKey: 'ownerUserId' });

  LeagueModel.hasMany(LeagueMemberModel, { as: 'members', foreignKey: 'leagueId' });
  LeagueMemberModel.belongsTo(LeagueModel, { as: 'league', foreignKey: 'leagueId' });

  UserModel.hasMany(LeagueMemberModel, { as: 'leagueMemberships', foreignKey: 'userId' });
  LeagueMemberModel.belongsTo(UserModel, { as: 'user', foreignKey: 'userId' });

  BadgeModel.hasMany(BadgeRuleModel, { as: 'rules', foreignKey: 'badgeId' });
  BadgeRuleModel.belongsTo(BadgeModel, { as: 'badge', foreignKey: 'badgeId' });

  BadgeModel.hasMany(UserBadgeModel, { as: 'userBadges', foreignKey: 'badgeId' });
  UserBadgeModel.belongsTo(BadgeModel, { as: 'badge', foreignKey: 'badgeId' });

  UserModel.hasMany(UserBadgeModel, { as: 'userBadges', foreignKey: 'userId' });
  UserBadgeModel.belongsTo(UserModel, { as: 'user', foreignKey: 'userId' });

  UserModel.hasMany(GamePlayModel, { as: 'gamePlays', foreignKey: 'userId' });
  GamePlayModel.belongsTo(UserModel, { as: 'user', foreignKey: 'userId' });

  UserModel.hasMany(PushTokenModel, { as: 'pushTokens', foreignKey: 'userId' });
  PushTokenModel.belongsTo(UserModel, { as: 'user', foreignKey: 'userId' });

  PredictionModel.hasMany(PredictionRewardOptionModel, {
    as: 'rewardOptions',
    foreignKey: 'predictionId',
  });
  PredictionRewardOptionModel.belongsTo(PredictionModel, {
    as: 'prediction',
    foreignKey: 'predictionId',
  });

  SeasonModel.hasMany(SeasonScoreModel, { as: 'scores', foreignKey: 'seasonId' });
  SeasonScoreModel.belongsTo(SeasonModel, { as: 'season', foreignKey: 'seasonId' });
  SeasonScoreModel.belongsTo(UserModel, { as: 'user', foreignKey: 'userId' });

  SeasonFinalStandingModel.belongsTo(SeasonModel, { as: 'season', foreignKey: 'seasonId' });
  SeasonFinalStandingModel.belongsTo(UserModel, { as: 'user', foreignKey: 'userId' });

  UserModel.hasOne(GarageWalletModel, { as: 'garageWallet', foreignKey: 'userId' });
  GarageWalletModel.belongsTo(UserModel, { as: 'user', foreignKey: 'userId' });

  return {
    UserModel,
    ProfileModel,
    FriendRequestModel,
    DirectMessageModel,
    RaceSessionModel,
    PredictionModel,
    PronosticModel,
    PronosticDetailModel,
    ChatChannelModel,
    ChannelMessageModel,
    LeagueModel,
    LeagueMemberModel,
    BadgeModel,
    BadgeRuleModel,
    UserBadgeModel,
    GamePlayModel,
    PushTokenModel,
    SeasonModel,
    PredictionRewardOptionModel,
    ChampionshipScoreEventModel,
    SeasonScoreModel,
    SeasonFinalStandingModel,
    GarageWalletModel,
    GarageTransactionModel,
  };
}
